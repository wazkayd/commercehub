"use client";

import { PASSWORD_MIN_LENGTH, authResponseSchema } from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";
import styles from "./panels.module.css";

type Result = { tone: "success" | "danger"; message: string } | null;

/** The signed-in administrator's own name and password. */
export function AccountSettings({ name, email }: { name: string; email: string }) {
  const router = useRouter();

  const [newName, setNewName] = useState(name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [nameResult, setNameResult] = useState<Result>(null);
  const [savingName, setSavingName] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [passwordResult, setPasswordResult] = useState<Result>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (savingName) return;
    setSavingName(true);
    setNameError(undefined);
    setNameResult(null);
    try {
      const { user } = await apiRequest("/admin/settings/account", { method: "PATCH", body: { name: newName }, schema: authResponseSchema });
      setNewName(user.name);
      setNameResult({ tone: "success", message: "Your name has been updated." });
      // The name also appears in the account menu, which the server renders.
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors().name) setNameError(error.fieldErrors().name);
      else setNameResult({ tone: "danger", message: error instanceof ApiRequestError ? error.message : "Could not save your name. Please try again." });
    } finally {
      setSavingName(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (savingPassword) return;
    setPasswordResult(null);
    // Checked here only to save a round trip; the server applies the same rules.
    if (next !== confirm) {
      setPasswordErrors({ confirm: "The two new passwords do not match" });
      return;
    }
    setSavingPassword(true);
    setPasswordErrors({});
    try {
      await apiRequest("/admin/settings/password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setConfirm("");
      setPasswordResult({ tone: "success", message: "Your password has been changed. Any other devices signed in to this account have been signed out." });
    } catch (error) {
      if (error instanceof ApiRequestError && error.issues.length > 0) setPasswordErrors(error.fieldErrors());
      else setPasswordResult({ tone: "danger", message: error instanceof ApiRequestError ? error.message : "Could not change your password. Please try again." });
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className={styles.columns}>
      <section className={styles.card} aria-labelledby="profile-title">
        <h2 id="profile-title" className={styles.cardTitle}>
          Your profile
        </h2>
        <form onSubmit={saveName} className={styles.form} noValidate>
          {nameResult ? <Alert tone={nameResult.tone}>{nameResult.message}</Alert> : null}
          <TextField label="Name" value={newName} onChange={(event) => setNewName(event.target.value)} error={nameError} autoComplete="name" maxLength={80} required />
          <TextField label="Email" value={email} readOnly hint="Your sign-in email cannot be changed here" />
          <div className={styles.formActions}>
            <Button type="submit" pending={savingName}>
              Save name
            </Button>
          </div>
        </form>
      </section>

      <section className={styles.card} aria-labelledby="password-title">
        <h2 id="password-title" className={styles.cardTitle}>
          Change password
        </h2>
        <form onSubmit={savePassword} className={styles.form} noValidate>
          {passwordResult ? <Alert tone={passwordResult.tone}>{passwordResult.message}</Alert> : null}
          <TextField
            label="Current password"
            type="password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            error={passwordErrors.currentPassword}
            autoComplete="current-password"
            required
          />
          <TextField
            label="New password"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
            type="password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            error={passwordErrors.newPassword}
            autoComplete="new-password"
            required
          />
          <TextField
            label="Confirm new password"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            error={passwordErrors.confirm}
            autoComplete="new-password"
            required
          />
          <div className={styles.formActions}>
            <Button type="submit" pending={savingPassword}>
              Change password
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
