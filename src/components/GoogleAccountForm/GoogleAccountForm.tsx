import { useState } from "react";
import { actions } from "astro:actions";
import { validateUsername } from "../../utils/validation";
import "../../styles/form.css";

interface Props {
  // "signup" asks a new member for a username; "link" asks for the password
  // of the account that already has this email.
  step: "signup" | "link";
  email: string;
  suggestedUsername?: string;
}

export default function GoogleAccountForm({ step, email, suggestedUsername = "" }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const signup = step === "signup";

  async function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);
    if (signup) {
      const invalid = validateUsername(formData.get("username")?.toString().trim() ?? "");
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    setLoading(true);
    let actionError: { message: string } | undefined;
    try {
      ({ error: actionError } = signup
        ? await actions.completeGoogleSignup(formData)
        : await actions.linkGoogleAccount(formData));
    } catch {
      actionError = { message: "Something went wrong. Please try again." };
    }
    if (actionError) {
      setLoading(false);
      setError(actionError.message);
      return;
    }
    window.location.assign("/profile");
  }

  return (
    <form className="cnf-form" onSubmit={handleSubmit} noValidate>
      <p>
        {signup
          ? `Choose a username to finish joining as ${email}. It's shown on the site.`
          : `There's already an account for ${email}. Enter its password to connect Google to it.`}
      </p>
      {error && <div className="cnf-form__message--error" role="alert">{error}</div>}
      <div className="cnf-form__group">
        <label className="cnf-form__label" htmlFor="google-field">{signup ? "Username" : "Password"}</label>
        <input
          id="google-field"
          type={signup ? "text" : "password"}
          name={signup ? "username" : "password"}
          className="cnf-form__input"
          defaultValue={signup ? suggestedUsername : ""}
          autoComplete={signup ? "username" : "current-password"}
          required
        />
        {signup && <p className="cnf-form__hint">3-20 characters: letters, numbers, and underscores only.</p>}
      </div>
      {signup && (
        <p className="cnf-form__hint">By joining, you agree to our <a href="/privacy">Privacy Policy</a>.</p>
      )}
      <button type="submit" disabled={loading} aria-busy={loading} className={`cnf-form__submit cnf-button cnf-button__gold${loading ? " cnf-button--loading" : ""}`}>
        <span className="cnf-button__text">{signup ? "Join" : "Connect"}</span>
      </button>
    </form>
  );
}
