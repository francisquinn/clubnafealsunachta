import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import TopicActions from "./TopicActions";

const mockDeleteTopic = vi.fn();

vi.mock("astro:actions", async () =>
  (await import("../../test/astroActions")).mockActions(() => ({ deleteTopic: mockDeleteTopic })),
);

function renderInBank() {
  return render(
    <table>
      <tbody>
        <tr>
          <td>Freedom</td>
          <td>aoife</td>
          <td>
            <TopicActions id={7} title="Freedom" kind="topic" />
          </td>
        </tr>
        <tr>
          <td>Luck</td>
          <td>marco</td>
          <td />
        </tr>
      </tbody>
    </table>,
  );
}

beforeEach(() => {
  mockDeleteTopic.mockReset();
  vi.stubGlobal("confirm", vi.fn(() => true));
});

describe("TopicActions delete error", () => {
  it("shows a failed delete on its own full-width row under the topic's row", async () => {
    mockDeleteTopic.mockResolvedValue({ error: { message: "Could not delete the topic" } });
    renderInBank();
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Freedom"' }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not delete the topic");
    const errorRow = alert.closest("tr");
    expect(errorRow).toHaveClass("cnf-admin-error-row");
    expect(errorRow!.previousElementSibling).toHaveTextContent("Freedom");
    expect(errorRow!.nextElementSibling).toHaveTextContent("Luck");
    expect(errorRow!.querySelector("td")).toHaveAttribute("colspan", "3");
    // not squeezed into the icon cell
    expect(alert.closest(".cnf-topic-actions")).toBeNull();
  });

  it("removes the error row when the next attempt starts", async () => {
    mockDeleteTopic.mockResolvedValueOnce({ error: { message: "Could not delete the topic" } });
    renderInBank();
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Freedom"' }));
    await screen.findByRole("alert");

    mockDeleteTopic.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Freedom"' }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(document.querySelector(".cnf-admin-error-row")).toBeNull();
  });

  it("keeps the message inline when the buttons aren't in a table row", async () => {
    mockDeleteTopic.mockResolvedValue({ error: { message: "Could not delete the topic" } });
    render(
      <div>
        <TopicActions id={7} title="Freedom" kind="topic" />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Freedom"' }));

    const alert = await screen.findByRole("alert");
    expect(alert.closest(".cnf-topic-actions")).not.toBeNull();
    expect(document.querySelector(".cnf-admin-error-row")).toBeNull();
  });
});
