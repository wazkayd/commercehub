"use client";

import { categoryInputSchema, slugify, type AdminCategory } from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { orderAsTree } from "@/lib/category-tree";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { SelectField, TextAreaField } from "../ui/FormFields";
import { StatePanel } from "../ui/StatePanel";
import { TextField } from "../ui/TextField";
import styles from "./admin.module.css";

interface CategoryManagerProps {
  categories: AdminCategory[];
}

export function CategoryManager({ categories }: CategoryManagerProps) {
  const router = useRouter();
  const [editing, setEditing] = useState<AdminCategory | null>(null);
  const [formKey, setFormKey] = useState(0); // remount the form to clear it
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const [toDelete, setToDelete] = useState<AdminCategory | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const rows = orderAsTree(categories);
  // Only top-level categories can be parents, and a category with children cannot be nested.
  const parentOptions = categories.filter((category) => category.parentId === null && category.id !== editing?.id);
  const canHaveParent = !editing || editing.childCount === 0;

  function resetForm(nextEditing: AdminCategory | null) {
    setEditing(nextEditing);
    setFormKey((key) => key + 1);
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = categoryInputSchema.safeParse({
      name: values.name,
      slug: values.slug ? values.slug : undefined,
      description: values.description,
      parentId: values.parentId ? values.parentId : null,
      sortOrder: values.sortOrder === "" ? 0 : values.sortOrder,
    });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      setFieldErrors(errors);
      setFormError(null);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    setNotice(null);
    try {
      await apiRequest(editing ? `/admin/categories/${editing.id}` : "/admin/categories", {
        method: editing ? "PATCH" : "POST",
        body: parsed.data,
      });
      setNotice(editing ? `Saved “${parsed.data.name}”.` : `Added “${parsed.data.name}”.`);
      resetForm(null);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFieldErrors(error.fieldErrors());
        setFormError(error.issues.length > 0 ? null : error.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiRequest(`/admin/categories/${toDelete.id}`, { method: "DELETE" });
      setNotice(`Deleted “${toDelete.name}”.`);
      if (editing?.id === toDelete.id) resetForm(null);
      setToDelete(null);
      router.refresh();
    } catch (error) {
      setDeleteError(error instanceof ApiRequestError ? error.message : "Could not delete the category. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className={styles.split}>
      <div className={styles.stack}>
        {notice ? <Alert tone="success">{notice}</Alert> : null}

        {rows.length === 0 ? (
          <StatePanel title="No categories yet">
            Categories group your products so customers can browse them. Add your first one with the form.
          </StatePanel>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Web address</th>
                  <th scope="col" className={styles.numeric}>
                    Products
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((category) => (
                  <tr key={category.id}>
                    <td data-label="Category" className={category.parentId ? styles.child : undefined}>
                      <strong>{category.name}</strong>
                    </td>
                    <td data-label="Web address" className={styles.muted}>
                      /{category.slug}
                    </td>
                    <td data-label="Products" className={styles.numeric}>
                      {category.productCount}
                    </td>
                    <td data-label="Actions">
                      <div className={styles.actions}>
                        <Button variant="text" onClick={() => resetForm(category)} aria-label={`Edit ${category.name}`}>
                          Edit
                        </Button>
                        <Button
                          variant="text"
                          onClick={() => {
                            setDeleteError(null);
                            setToDelete(category);
                          }}
                          aria-label={`Delete ${category.name}`}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <section className={styles.card} aria-labelledby="category-form-title">
        <h2 id="category-form-title" className={styles.cardTitle}>
          {editing ? `Edit “${editing.name}”` : "Add a category"}
        </h2>
        <form key={formKey} onSubmit={handleSubmit} noValidate className={styles.stack}>
          {formError ? <Alert tone="danger">{formError}</Alert> : null}

          <TextField label="Name" name="name" defaultValue={editing?.name ?? ""} required error={fieldErrors.name} />
          <TextField
            label="Web address"
            name="slug"
            defaultValue={editing?.slug ?? ""}
            hint={
              editing
                ? "Changing this breaks existing links to the category."
                : "Optional. Leave empty to create it from the name."
            }
            placeholder={editing ? undefined : slugify("Example name")}
            autoCapitalize="none"
            spellCheck={false}
            error={fieldErrors.slug}
          />
          {canHaveParent ? (
            <SelectField label="Parent category" name="parentId" defaultValue={editing?.parentId ?? ""} error={fieldErrors.parentId}>
              <option value="">None (top level)</option>
              {parentOptions.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
          ) : (
            <p className={styles.muted}>This category has sub-categories, so it stays at the top level.</p>
          )}
          <TextAreaField
            label="Description"
            name="description"
            rows={3}
            defaultValue={editing?.description ?? ""}
            hint="Optional. Shown on the category page."
            error={fieldErrors.description}
          />
          <TextField
            label="Sort order"
            name="sortOrder"
            type="number"
            min={0}
            defaultValue={editing?.sortOrder ?? 0}
            hint="Lower numbers appear first."
            error={fieldErrors.sortOrder}
          />

          <div className={styles.actions}>
            <Button type="submit" pending={pending}>
              {editing ? "Save changes" : "Add category"}
            </Button>
            {editing ? (
              <Button variant="secondary" onClick={() => resetForm(null)} disabled={pending}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Delete “${toDelete?.name ?? ""}”?`}
        confirmLabel="Delete category"
        pending={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        This cannot be undone. A category that still has products or sub-categories cannot be deleted.
      </ConfirmDialog>
    </div>
  );
}
