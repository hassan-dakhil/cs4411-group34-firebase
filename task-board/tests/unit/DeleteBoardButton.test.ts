import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GroupRecord } from "../../src/types/firestore";

const state = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  browserOnline: true,
  simulatedOffline: false,
}));

vi.mock("../../src/contexts/useAuth", () => ({
  useAuth: () => ({ user: state.user }),
}));
vi.mock("../../src/hooks/useConnectionStatus", () => ({
  useConnectionStatus: () => ({
    browserOnline: state.browserOnline,
    simulatedOffline: state.simulatedOffline,
    realtimeDbConnected: true,
  }),
}));
vi.mock("../../src/services/taskBoards", () => ({ deleteTaskBoard: vi.fn() }));

import { DeleteBoardButton } from "../../src/components/groups/DeleteBoardButton";

const group: GroupRecord = {
  id: "selected-board", name: "Test board", ownerId: "owner",
  memberIds: ["owner", "member"], createdAt: null,
};
const render = () => renderToStaticMarkup(createElement(DeleteBoardButton, {
  group, onDeleted: vi.fn(),
}));

beforeEach(() => {
  state.user = { uid: "owner" };
  state.browserOnline = true;
  state.simulatedOffline = false;
});

describe("DeleteBoardButton", () => {
  test("shows an enabled delete button for the owner", () => {
    const html = render();
    expect(html).toContain("Delete board");
    expect(html).not.toContain("disabled=");
  });

  test.each([null, { uid: "member" }])("hides the button for non-owners: %j", (user) => {
    state.user = user;
    expect(render()).toBe("");
  });

  test("disables deletion while the browser is offline", () => {
    state.browserOnline = false;
    expect(render()).toContain('disabled=""');
  });

  test("disables deletion while simulating offline mode", () => {
    state.simulatedOffline = true;
    expect(render()).toContain('disabled=""');
  });
});
