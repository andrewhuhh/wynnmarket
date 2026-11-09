import { NextResponse } from "next/server";

const VALID_CATEGORIES = ["Bug Report", "Feature Request", "Other"] as const;

type FeedbackCategory = (typeof VALID_CATEGORIES)[number];

type FeedbackPayload = {
  category?: string;
  message?: string;
  email?: string;
};

export async function POST(request: Request) {
  const webhookUrl = process.env.DISCORD_FEEDBACK_WEBHOOK_URL;

  if (!webhookUrl) {
    return NextResponse.json(
      { error: "Feedback system not configured" },
      { status: 503 }
    );
  }

  let payload: FeedbackPayload;

  try {
    payload = (await request.json()) as FeedbackPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const category = typeof payload.category === "string" ? payload.category.trim() : "";
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim() : "";

  if (!category || !message) {
    return NextResponse.json(
      { error: "Category and message are required." },
      { status: 400 }
    );
  }

  if (!VALID_CATEGORIES.includes(category as FeedbackCategory)) {
    return NextResponse.json({ error: "Invalid category." }, { status: 400 });
  }

  const embedColor =
    category === "Bug Report"
      ? 0xff0000
      : category === "Feature Request"
      ? 0x00ff00
      : 0x0000ff;

  const webhookPayload = {
    embeds: [
      {
        title: `Feedback: ${category}`,
        description: message,
        color: embedColor,
        fields: email ? [{ name: "Email", value: email }] : [],
        timestamp: new Date().toISOString(),
      },
    ],
  };

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(webhookPayload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error("Discord webhook request failed", response.status, errorBody);
      return NextResponse.json({ error: "Failed to send feedback." }, { status: 502 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Discord webhook request failed", error);
    return NextResponse.json({ error: "Failed to send feedback." }, { status: 502 });
  }
}
