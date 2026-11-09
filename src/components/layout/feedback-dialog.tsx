"use client";

import { useReducer, useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { trackEvent } from "@/lib/analytics";
import { toast } from "sonner";

const FEEDBACK_CATEGORIES = ["Bug Report", "Feature Request", "Other"] as const;

type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

interface FeedbackFormState {
  category: FeedbackCategory | "";
  message: string;
  email: string;
  isSubmitting: boolean;
}

type FeedbackFormAction =
  | { type: "category"; value: FeedbackCategory }
  | { type: "message"; value: string }
  | { type: "email"; value: string }
  | { type: "submitting"; value: boolean }
  | { type: "reset" };

const initialFeedbackFormState: FeedbackFormState = {
  category: "",
  message: "",
  email: "",
  isSubmitting: false,
};

function feedbackFormReducer(
  state: FeedbackFormState,
  action: FeedbackFormAction
): FeedbackFormState {
  if (action.type === "category") return { ...state, category: action.value };
  if (action.type === "message") return { ...state, message: action.value };
  if (action.type === "email") return { ...state, email: action.value };
  if (action.type === "submitting") return { ...state, isSubmitting: action.value };
  return initialFeedbackFormState;
}

interface FeedbackDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function FeedbackDialog(props: FeedbackDialogProps = {}) {
  const isControlled = props.open !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const open = isControlled ? props.open! : internalOpen;
  const setOpen = isControlled
    ? (props.onOpenChange ?? (() => undefined))
    : setInternalOpen;
  const [formState, dispatchForm] = useReducer(feedbackFormReducer, initialFeedbackFormState);
  const { category, message, email, isSubmitting } = formState;

  const resetForm = () => {
    dispatchForm({ type: "reset" });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmedCategory = category.trim();
    const trimmedMessage = message.trim();
    const trimmedEmail = email.trim();

    if (!trimmedCategory || !trimmedMessage) {
      toast.error("Category and message are required.");
      return;
    }

    dispatchForm({ type: "submitting", value: true });

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          category: trimmedCategory,
          message: trimmedMessage,
          email: trimmedEmail.length > 0 ? trimmedEmail : undefined,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const errorMessage = data?.error ?? "Failed to send feedback.";
        toast.error(errorMessage);
        return;
      }

      toast.success("Feedback sent. Thank you!");
      trackEvent(
        "feedback_submitted",
        {
          category: trimmedCategory,
          has_email: trimmedEmail.length > 0,
          message_length: trimmedMessage.length,
        },
        { createPersonProfile: true }
      );
      resetForm();
      setOpen(false);
    } catch {
      toast.error("Failed to send feedback.");
    } finally {
      dispatchForm({ type: "submitting", value: false });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <DialogTrigger asChild>
          <Button
            variant="secondary"
            size="icon"
            className="size-9 border"
            aria-label="Send feedback"
          >
            <Image
              src="/category-icons/feedback.png"
              alt=""
              width={20}
              height={20}
              className="size-5 object-contain [image-rendering:pixelated]"
              aria-hidden="true"
            />
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            Report bugs, request features, or share ideas to improve the site.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} aria-busy={isSubmitting}>
          <div className="space-y-2">
            <label htmlFor="feedback-category" className="text-sm font-medium">
              Category
            </label>
            <Select
              value={category || undefined}
              onValueChange={(value) =>
                dispatchForm({ type: "category", value: value as FeedbackCategory })
              }
            >
              <SelectTrigger id="feedback-category" className="w-full" disabled={isSubmitting}>
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent>
                {FEEDBACK_CATEGORIES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label htmlFor="feedback-message" className="text-sm font-medium">
              Message
            </label>
            <Textarea
              id="feedback-message"
              placeholder="Share details..."
              value={message}
              onChange={(event) => dispatchForm({ type: "message", value: event.target.value })}
              disabled={isSubmitting}
              required
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="feedback-email" className="text-sm font-medium">
              Email (optional)
            </label>
            <Input
              id="feedback-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => dispatchForm({ type: "email", value: event.target.value })}
              disabled={isSubmitting}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Sending..." : "Send feedback"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
