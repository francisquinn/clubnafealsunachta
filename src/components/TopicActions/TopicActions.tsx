import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { actions } from "astro:actions";

// Row buttons on /admin/topics. A pending suggestion gets Approve / Reject;
// a topic in the bank gets Delete. Each asks first where it can't be undone,
// then reloads the list. In the bank's table a failure is shown on its own
// full-width line under the row (a row added after it), not squeezed into the
// narrow icon cell.
type TopicActionsProps = {
  id: number;
  title: string;
  kind: "suggestion" | "topic";
};

export default function TopicActions({ id, title, kind }: TopicActionsProps) {
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const rootRef = useRef<HTMLSpanElement>(null);
  const [errorCell, setErrorCell] = useState<HTMLTableCellElement | null>(null);

  useEffect(() => {
    const row = rootRef.current?.closest("tr");
    if (!errorMessage || !row) {
      setErrorCell(null);
      return;
    }
    const errorRow = document.createElement("tr");
    errorRow.className = "cnf-admin-error-row";
    const cell = document.createElement("td");
    cell.colSpan = row.children.length;
    errorRow.appendChild(cell);
    row.after(errorRow);
    setErrorCell(cell);
    return () => errorRow.remove();
  }, [errorMessage]);

  async function run(action: "approve" | "reject" | "delete") {
    if (action === "reject" && !window.confirm(`Reject and delete the suggestion "${title}"?`)) return;
    if (action === "delete" && !window.confirm(`Delete "${title}" from the topic bank?`)) return;

    setBusy(true);
    setErrorMessage("");
    try {
      const call = action === "approve" ? actions.approveTopic : action === "reject" ? actions.rejectTopic : actions.deleteTopic;
      const { error } = await call({ id });
      if (error) {
        setErrorMessage(error.message);
        setBusy(false);
        return;
      }
      window.location.reload();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unknown error");
      setBusy(false);
    }
  }

  return (
    <span className="cnf-topic-actions" ref={rootRef}>
      {kind === "suggestion" ? (
        <>
          <button
            type="button"
            className="cnf-topic-actions__icon cnf-topic-actions__icon--approve"
            disabled={busy}
            onClick={() => run("approve")}
            aria-label={`Approve "${title}"`}
            title="Approve"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="cnf-topic-actions__icon cnf-topic-actions__icon--reject"
            disabled={busy}
            onClick={() => run("reject")}
            aria-label={`Reject "${title}"`}
            title="Reject"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
              <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </button>
        </>
      ) : (
        <>
          <a
            href={`/admin/topics/${id}/edit`}
            className="cnf-admin-icon cnf-admin-icon--edit"
            aria-label={`Edit "${title}"`}
            title="Edit"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
              <path
                d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
          <button
            type="button"
            className="cnf-admin-icon cnf-admin-icon--delete"
            disabled={busy}
            onClick={() => run("delete")}
            aria-label={`Delete "${title}"`}
            title="Delete"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
              <path
                d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </>
      )}
      {errorMessage && !rootRef.current?.closest("tr") && (
        <span className="cnf-form__message--error" role="alert">
          {errorMessage}
        </span>
      )}
      {errorMessage && errorCell &&
        createPortal(
          <span className="cnf-form__message--error" role="alert">
            {errorMessage}
          </span>,
          errorCell,
        )}
    </span>
  );
}
