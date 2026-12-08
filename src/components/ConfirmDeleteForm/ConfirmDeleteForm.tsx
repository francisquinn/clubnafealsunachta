import { useState } from "react";
import { actions } from "astro:actions";
import { clearCachedMember } from "../../utils/session";
import "../../styles/form.css";

export default function ConfirmDeleteForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setDeleting(true);
    let actionError: { message: string } | undefined;
    try {
      ({ error: actionError } = await actions.confirmAccountDeletion(new FormData(e.currentTarget)));
    } catch {
      actionError = { message: "Something went wrong. Please try again." };
    }
    if (actionError) {
      setDeleting(false);
      setError(actionError.message);
      return;
    }
    clearCachedMember();
    window.location.assign("/");
  }

  return (
    <form className="cnf-form" onSubmit={handleSubmit}>
      <input type="hidden" name="token" value={token} />
      <p>This can't be undone. Your account, photo, chapter memberships and RSVPs are deleted. Posts and events you wrote stay, shown as by "Former member".</p>
      {error && <div className="cnf-form__message--error" role="alert">{error}</div>}
      <button type="submit" disabled={deleting} aria-busy={deleting} className={`cnf-button cnf-button__danger${deleting ? " cnf-button--loading" : ""}`}>
        <span className="cnf-button__text">Delete my account</span>
      </button>
    </form>
  );
}
