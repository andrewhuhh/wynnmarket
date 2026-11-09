import { NextResponse } from "next/server";
import {
  checkApiRateLimit,
  getClientIp,
  rateLimitHeaders,
} from "@/lib/api-rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

const MESSAGE_COOLDOWN_SECONDS = 3;
const MAX_MESSAGES_PER_MINUTE = 10;
const MAX_MESSAGES_PER_COOLDOWN = 1;
const MAX_MESSAGE_LENGTH = 500;
const MAX_DISPLAY_NAME_LENGTH = 30;
const MAX_USER_ID_LENGTH = 80;

type ChatPayload = {
  message?: string;
  user_id?: string;
  display_name?: string | null;
};

async function sendToDiscord(
  message: string,
  displayName: string | null,
  userId: string,
) {
  const webhookUrl = process.env.DISCORD_MESSAGES_WEBHOOK_URL;
  if (!webhookUrl) {
    return; // Silently skip if webhook URL is not configured
  }

  try {
    const username = displayName || `User ${userId.substring(0, 8)}`;
    const content =
      message.length > 2000 ? message.substring(0, 1997) + "..." : message;

    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `**${username}**: ${content}`,
      }),
    });
  } catch (error) {
    // Silently fail - don't block the chat message if Discord fails
    console.error("Error sending message to Discord:", error);
  }
}

function sanitizeText(raw: string) {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function validateMessage(message: string) {
  if (!message) return "Message is required.";
  if (message.length > MAX_MESSAGE_LENGTH) {
    return `Message exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters.`;
  }
  if (
    message.length > 50 &&
    message.split(/\s+/).length < message.length * 0.1
  ) {
    return "Message contains too much whitespace.";
  }
  const repeatedCharPattern = /(.)\1{20,}/;
  if (repeatedCharPattern.test(message)) {
    return "Message contains too many repeated characters.";
  }
  return null;
}

function validateDisplayName(name: string) {
  if (name.length > MAX_DISPLAY_NAME_LENGTH) {
    return `Name exceeds maximum length of ${MAX_DISPLAY_NAME_LENGTH} characters.`;
  }
  if (name.length > 10 && name.split(/\s+/).length < name.length * 0.2) {
    return "Name contains too much whitespace.";
  }
  const repeatedCharPattern = /(.)\1{10,}/;
  if (repeatedCharPattern.test(name)) {
    return "Name contains too many repeated characters.";
  }
  return null;
}

function rateLimitResponse(
  error: string,
  result: Awaited<ReturnType<typeof checkApiRateLimit>>,
  maxRequests: number,
) {
  return NextResponse.json(
    { error },
    {
      status: 429,
      headers: {
        ...rateLimitHeaders(result, maxRequests),
        "Retry-After": String(result.retryAfterSeconds),
      },
    },
  );
}

export async function POST(request: Request) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !(process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)
  ) {
    return NextResponse.json(
      { error: "Chat system not configured." },
      { status: 503 },
    );
  }

  let payload: ChatPayload;
  try {
    payload = (await request.json()) as ChatPayload;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 },
    );
  }

  const message = sanitizeText(
    typeof payload.message === "string" ? payload.message : "",
  );
  const userId = sanitizeText(
    typeof payload.user_id === "string" ? payload.user_id : "",
  );
  const displayNameRaw =
    typeof payload.display_name === "string" ? payload.display_name : "";
  const displayName = displayNameRaw ? sanitizeText(displayNameRaw) : null;

  if (!userId) {
    return NextResponse.json(
      { error: "User id is required." },
      { status: 400 },
    );
  }
  if (userId.length > MAX_USER_ID_LENGTH) {
    return NextResponse.json(
      { error: "User id exceeds maximum length." },
      { status: 400 },
    );
  }

  const messageError = validateMessage(message);
  if (messageError) {
    return NextResponse.json({ error: messageError }, { status: 400 });
  }

  if (displayName) {
    const nameError = validateDisplayName(displayName);
    if (nameError) {
      return NextResponse.json({ error: nameError }, { status: 400 });
    }
  }

  const clientIp = getClientIp(request);
  const supabase = createSupabaseAdminClient();

  try {
    const cooldownLimit = await checkApiRateLimit(
      supabase,
      `chat:messages:cooldown:${clientIp}`,
      MAX_MESSAGES_PER_COOLDOWN,
      MESSAGE_COOLDOWN_SECONDS,
    );
    if (!cooldownLimit.allowed) {
      const remaining = cooldownLimit.retryAfterSeconds;
      return rateLimitResponse(
        `Please wait ${remaining} second${remaining > 1 ? "s" : ""} before sending another message.`,
        cooldownLimit,
        MAX_MESSAGES_PER_COOLDOWN,
      );
    }

    const minuteLimit = await checkApiRateLimit(
      supabase,
      `chat:messages:minute:${clientIp}`,
      MAX_MESSAGES_PER_MINUTE,
      60,
    );
    if (!minuteLimit.allowed) {
      return rateLimitResponse(
        `Rate limit exceeded. Maximum ${MAX_MESSAGES_PER_MINUTE} messages per minute.`,
        minuteLimit,
        MAX_MESSAGES_PER_MINUTE,
      );
    }

    const { error } = await supabase.from("chat_messages").insert({
      message,
      user_id: userId,
      display_name: displayName,
    });

    if (error) {
      console.error("Error sending chat message:", error);
      return NextResponse.json(
        { error: "Failed to send message. Please try again." },
        { status: 500 },
      );
    }

    // Send to Discord webhook (non-blocking)
    sendToDiscord(message, displayName, userId).catch(() => {
      // Already handled in sendToDiscord
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error sending chat message:", error);
    return NextResponse.json(
      { error: "Failed to send message. Please try again." },
      { status: 500 },
    );
  }
}
