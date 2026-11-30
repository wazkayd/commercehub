"use client";

import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGES_PER_PRODUCT,
  MAX_IMAGE_BYTES,
  imageAltTextSchema,
  type ProductImage,
} from "@commercehub/contracts";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { TextField } from "../ui/TextField";
import styles from "./admin.module.css";

interface ImageManagerProps {
  productId: string;
  images: ProductImage[];
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError ? (error.issues[0]?.message ?? error.message) : fallback;
}

export function ImageManager({ productId, images }: ImageManagerProps) {
  const router = useRouter();
  const base = `/admin/products/${productId}/images`;

  const [uploadKey, setUploadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ProductImage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const full = images.length >= MAX_IMAGES_PER_PRODUCT;

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading) return;

    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    const errors: Record<string, string> = {};

    // Checked here for a quick answer; the server checks the real file contents again.
    if (!(file instanceof File) || file.size === 0) errors.file = "Choose an image to upload";
    else if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) errors.file = "Upload a JPEG, PNG or WebP image";
    else if (file.size > MAX_IMAGE_BYTES) errors.file = `Image must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller`;

    const altText = imageAltTextSchema.safeParse(form.get("altText"));
    if (!altText.success) errors.altText = altText.error.issues[0]?.message ?? "Describe the image";

    if (Object.keys(errors).length > 0) {
      setUploadErrors(errors);
      return;
    }

    setUploading(true);
    setUploadErrors({});
    setError(null);
    try {
      await apiRequest(base, { method: "POST", body: form });
      setUploadKey((key) => key + 1);
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length > 0) setUploadErrors(caught.fieldErrors());
      else setError(messageOf(caught, "Could not upload the image. Try again."));
    } finally {
      setUploading(false);
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const order = images.map((image) => image.id);
    const target = index + direction;
    [order[index], order[target]] = [order[target]!, order[index]!];

    setBusyId(images[index]!.id);
    setError(null);
    try {
      await apiRequest(`${base}/order`, { method: "PUT", body: { imageIds: order } });
      router.refresh();
    } catch (caught) {
      setError(messageOf(caught, "Could not reorder the images. Try again."));
    } finally {
      setBusyId(null);
    }
  }

  async function saveAltText(image: ProductImage, value: string) {
    if (value.trim() === image.altText) return;
    const parsed = imageAltTextSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Describe the image");
      return;
    }
    setBusyId(image.id);
    setError(null);
    try {
      await apiRequest(`${base}/${image.id}`, { method: "PATCH", body: { altText: parsed.data } });
      router.refresh();
    } catch (caught) {
      setError(messageOf(caught, "Could not save the description. Try again."));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiRequest(`${base}/${toDelete.id}`, { method: "DELETE" });
      setToDelete(null);
      router.refresh();
    } catch (caught) {
      setDeleteError(messageOf(caught, "Could not delete the image. Try again."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className={`${styles.card} ${styles.stack}`} aria-labelledby="images-title">
      <div>
        <h2 id="images-title" className={styles.cardTitle}>
          Images
        </h2>
        <p className={styles.muted}>
          {images.length} of {MAX_IMAGES_PER_PRODUCT}. The first image is the main one shown in listings.
        </p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {images.length > 0 ? (
        <ol className={styles.imageList}>
          {images.map((image, index) => (
            <li key={image.id} className={styles.imageRow}>
              <Image src={image.url} alt={image.altText} width={72} height={72} unoptimized className={styles.imagePreview} />
              <div className={styles.stack}>
                <TextField
                  // Remount when the saved text changes so the field shows the stored value.
                  key={image.altText}
                  label={`Description of image ${index + 1}`}
                  defaultValue={image.altText}
                  onBlur={(event) => saveAltText(image, event.target.value)}
                  disabled={busyId === image.id}
                />
                <div className={styles.actions}>
                  <Button
                    variant="text"
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || busyId !== null}
                    aria-label={`Move image ${index + 1} earlier`}
                  >
                    Move up
                  </Button>
                  <Button
                    variant="text"
                    onClick={() => move(index, 1)}
                    disabled={index === images.length - 1 || busyId !== null}
                    aria-label={`Move image ${index + 1} later`}
                  >
                    Move down
                  </Button>
                  <Button
                    variant="text"
                    onClick={() => {
                      setDeleteError(null);
                      setToDelete(image);
                    }}
                    disabled={busyId !== null}
                    aria-label={`Delete image ${index + 1}`}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {full ? (
        <p className={styles.muted}>This product has the maximum number of images. Delete one to add another.</p>
      ) : (
        <form key={uploadKey} onSubmit={handleUpload} noValidate className={styles.stack}>
          <TextField
            label="Add an image"
            name="file"
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            hint={`JPEG, PNG or WebP, up to ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`}
            error={uploadErrors.file}
          />
          <TextField
            label="Description"
            name="altText"
            hint="Read aloud to customers who cannot see the image."
            placeholder="Black over-ear headphones, front view"
            error={uploadErrors.altText}
          />
          <div>
            <Button type="submit" variant="secondary" pending={uploading}>
              Upload image
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this image?"
        confirmLabel="Delete image"
        pending={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        The image is removed from the product and from storage. This cannot be undone.
      </ConfirmDialog>
    </section>
  );
}
