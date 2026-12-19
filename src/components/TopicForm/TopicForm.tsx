import { useState } from "react";
import { actions } from "astro:actions";
import { MAX_TOPIC_TITLE_LENGTH } from "../../lib/topics";

export type TopicFormInitialData = {
  id: number;
  title: string;
};

type TopicFormProps = {
  mode: "create" | "edit";
  initialData?: TopicFormInitialData;
};

export default function TopicForm({ mode, initialData }: TopicFormProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatus("loading");
    setErrorMessage("");

    const formData = new FormData(e.currentTarget);

    try {
      const action = mode === "edit" ? actions.updateTopic : actions.createTopic;
      const { error, data } = await action(formData);

      if (error) {
        setStatus("error");
        setErrorMessage(error.message);
        return;
      }

      if (data?.success) setStatus("success");
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Unknown error");
    }
  };

  if (status === "success") {
    return (
      <p className="cnf-form__message--success">
        {mode === "edit" ? "Topic updated" : "Topic added"} successfully! <a href="/admin/topics">Back to topics</a>
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="cnf-form">
      {mode === "edit" && <input type="hidden" name="id" value={initialData?.id ?? ""} />}

      <div className="cnf-form__group">
        <label className="cnf-form__label" htmlFor="title">
          Title *
        </label>
        <input
          className="cnf-form__input"
          type="text"
          id="title"
          name="title"
          defaultValue={initialData?.title}
          maxLength={MAX_TOPIC_TITLE_LENGTH}
          required
        />
        <small className="cnf-form__hint">Sentence case, e.g. "What is consent?"</small>
      </div>

      {status === "error" && <div className="cnf-form__message--error">{errorMessage}</div>}

      <button
        type="submit"
        disabled={status === "loading"}
        aria-busy={status === "loading"}
        className={`cnf-form__submit cnf-button cnf-button__gold ${status === "loading" ? "cnf-button--loading" : ""}`}
      >
        <span className="cnf-button__text">{mode === "edit" ? "Save changes" : "Add topic"}</span>
      </button>
    </form>
  );
}
