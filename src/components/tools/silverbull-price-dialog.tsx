"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/lib/use-media-query";
import { ImagePlus, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";

const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB — safe under Discord's 10 MB default limit
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"];
const ACCEPT_ATTR = ACCEPTED_TYPES.join(",");
const MAX_PLAYER_NAME_LENGTH = 32;

interface SilverbullPriceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SilverbullPriceDialog({
  open,
  onOpenChange,
}: SilverbullPriceDialogProps) {
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const titleId = useId();
  const descriptionId = useId();

  const body = (
    <SilverbullPriceForm
      onSubmitted={() => onOpenChange(false)}
      titleId={titleId}
      descriptionId={descriptionId}
    />
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg overflow-hidden">
          <DialogHeader>
            <DialogTitle id={titleId}>Submit Silverbull Share Price</DialogTitle>
            <DialogDescription id={descriptionId}>
              Upload a screenshot of the current Silverbull Share price from the
              in-game market. We use these to keep USD conversions accurate.
            </DialogDescription>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle id={titleId}>Submit Silverbull Share Price</DrawerTitle>
          <DrawerDescription id={descriptionId}>
            Upload a screenshot of the current Silverbull Share price from the
            in-game market. We use these to keep USD conversions accurate.
          </DrawerDescription>
        </DrawerHeader>
        <div className="max-h-[70vh] min-w-0 overflow-x-hidden overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]">
          {body}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

interface SilverbullPriceFormProps {
  onSubmitted: () => void;
  titleId: string;
  descriptionId: string;
}

const PLAYER_NAME_STORAGE_KEY = "silverbull-submitter-name";

function SilverbullPriceForm({
  onSubmitted,
  titleId,
  descriptionId,
}: SilverbullPriceFormProps) {
  const [playerName, setPlayerName] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const acceptedTypesLabel = useMemo(
    () => ACCEPTED_TYPES.map((t) => t.replace("image/", "").toUpperCase()).join(", "),
    []
  );
  const maxFileSizeLabel = useMemo(
    () => `${Math.round(MAX_FILE_SIZE_BYTES / 1024 / 1024)} MB`,
    []
  );

  const validateAndSetFile = useCallback(
    (next: File | null) => {
      if (!next) {
        setFile(null);
        setPreviewUrl(null);
        return;
      }
      if (!ACCEPTED_TYPES.includes(next.type)) {
        toast.error(`Unsupported file type. Use ${acceptedTypesLabel}.`);
        return;
      }
      if (next.size > MAX_FILE_SIZE_BYTES) {
        toast.error(`Image is too large. Max size is ${maxFileSizeLabel}.`);
        return;
      }
      const nextPreviewUrl = URL.createObjectURL(next);
      setFile(next);
      setPreviewUrl(nextPreviewUrl);
    },
    [acceptedTypesLabel, maxFileSizeLabel]
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    validateAndSetFile(next);
    // Reset input so picking the same file again still triggers change
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const next = event.dataTransfer.files?.[0] ?? null;
    validateAndSetFile(next);
  };

  const handleDragOver = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handlePlayerNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value.slice(0, MAX_PLAYER_NAME_LENGTH);
    setPlayerName(next);
  };

  const handleClearFile = () => {
    setFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      toast.error("Please add a screenshot before submitting.");
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("screenshot", file, file.name);
      const trimmedName = playerName.trim();
      if (trimmedName) {
        formData.append("playerName", trimmedName);
      }

      const response = await fetch("/api/silverbull-price", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        toast.error(data?.error ?? "Failed to submit screenshot.");
        return;
      }

      // Persist submitter name for next time
      if (typeof window !== "undefined") {
        try {
          if (trimmedName) {
            window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, trimmedName);
          } else {
            window.localStorage.removeItem(PLAYER_NAME_STORAGE_KEY);
          }
        } catch {
          // localStorage unavailable; ignore
        }
      }

      toast.success("Thanks! Screenshot submitted.");
      onSubmitted();
    } catch (error) {
      console.error("Failed to submit Silverbull screenshot", error);
      toast.error("Failed to submit screenshot.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      className="min-w-0 space-y-4"
      onSubmit={handleSubmit}
      aria-busy={isSubmitting}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <div className="min-w-0 space-y-2">
        <span className="block text-sm font-medium">Screenshot</span>
        {file && previewUrl ? (
          <div className="relative min-w-0 overflow-hidden rounded-md border bg-muted/30">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Selected screenshot preview"
              className="max-h-72 w-full object-contain"
            />
            <Button
              type="button"
              variant="secondary"
              size="icon-sm"
              className="absolute right-2 top-2 border shadow"
              onClick={handleClearFile}
              disabled={isSubmitting}
              aria-label="Remove selected screenshot"
            >
              <X className="size-4" />
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-background/80 px-3 py-2 text-xs text-muted-foreground">
              <span className="truncate">{file.name}</span>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </div>
          </div>
        ) : (
          <label
            htmlFor="silverbull-screenshot"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={
              "flex w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed bg-muted/20 px-4 py-8 text-center transition-colors hover:bg-muted/40 " +
              (isDragging ? "border-primary bg-primary/5" : "border-border")
            }
          >
            <ImagePlus className="size-6 text-muted-foreground" aria-hidden="true" />
            <div className="text-sm font-medium">
              Tap or drag an image here
            </div>
            <div className="max-w-full text-balance text-xs text-muted-foreground">
              {acceptedTypesLabel} · up to {maxFileSizeLabel}
            </div>
          </label>
        )}
        <Input
          ref={fileInputRef}
          id="silverbull-screenshot"
          type="file"
          accept={ACCEPT_ATTR}
          onChange={handleFileChange}
          className="sr-only"
          disabled={isSubmitting}
          tabIndex={file ? -1 : 0}
        />
      </div>

      <div className="space-y-3">
        <label htmlFor="silverbull-player-name" className="text-sm font-medium">
          Player name <span className="text-muted-foreground">(optional)</span>
        </label>
        <Input
          id="silverbull-player-name"
          type="text"
          placeholder="Leave blank to submit anonymously"
          value={playerName}
          onChange={handlePlayerNameChange}
          maxLength={MAX_PLAYER_NAME_LENGTH}
          disabled={isSubmitting}
          autoComplete="off"
        />
      </div>

      <DialogFooter className="w-full min-w-0">
        <Button type="submit" disabled={isSubmitting || !file}>
          {isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Sending...
            </>
          ) : (
            <>
              <Upload className="size-4" aria-hidden="true" />
              Submit
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
