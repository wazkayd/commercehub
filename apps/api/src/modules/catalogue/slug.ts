import { slugify } from "@commercehub/contracts";
import { HttpError } from "../../http/errors";

const MAX_ATTEMPTS = 50;

/**
 * Derives a free slug from a name: "desk-lamp", then "desk-lamp-2", "desk-lamp-3"…
 * `isTaken` is a read, so two simultaneous creates can still pick the same slug; the unique
 * index then rejects one of them, which callers report as a conflict.
 */
export async function generateUniqueSlug(name: string, isTaken: (slug: string) => Promise<boolean>): Promise<string> {
  const base = slugify(name);
  if (!base) {
    throw HttpError.validation([{ path: "name", message: "Name must contain at least one letter or number" }]);
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base.slice(0, 76)}-${attempt}`;
    if (!(await isTaken(candidate))) return candidate;
  }
  throw new HttpError("CONFLICT", "Could not find a free web address for this name. Enter one yourself.", [
    { path: "slug", message: "Enter a web address" },
  ]);
}

export function slugConflict(): HttpError {
  const message = "This web address is already in use";
  return new HttpError("CONFLICT", message, [{ path: "slug", message }]);
}
