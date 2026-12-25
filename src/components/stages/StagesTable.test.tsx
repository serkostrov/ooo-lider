// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { ProfileContext, type CurrentProfile } from "@/lib/profile";
import { StagesTable } from "./StagesTable";
import { useObjectStages, type ObjectStage } from "./data";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./ConditionToggle", () => ({ ConditionToggle: () => null }));
vi.mock("./data", () => ({
  useObjectStages: vi.fn(),
  useObjectConditions: () => ({}),
  useObjectPredecessors: () => ({}),
  useRefreshStages: () => vi.fn(),
  StatusBadge: () => null,
}));

const profile: CurrentProfile = {
  id: "admin",
  role_code: "admin",
  role_codes: ["admin"],
  full_name: "Администратор",
  role_name: "Администратор",
  is_admin: true,
};

it("keeps fetched substages collapsed until the user expands their parent", () => {
  const query = vi.mocked(useObjectStages);
  const parent = { id: "parent", parent_id: null, name: "Монтаж", number: 1, code: "1", sort: 1 } as ObjectStage;
  const child = { id: "child", parent_id: parent.id, name: "Сварка", number: 1, code: "1.1", sort: 2 } as ObjectStage;
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  const table = () => (
    <QueryClientProvider client={queryClient}>
      <ProfileContext.Provider value={profile}>
        <StagesTable objectId="object" />
      </ProfileContext.Provider>
    </QueryClientProvider>
  );

  query.mockReturnValue({ isLoading: true } as ReturnType<typeof useObjectStages>);
  const { rerender } = render(table());
  query.mockReturnValue({ data: [parent, child], isLoading: false } as ReturnType<typeof useObjectStages>);
  rerender(table());

  expect(screen.getByText("Монтаж")).toBeTruthy();
  expect(screen.queryByText("Сварка")).toBeNull();
  fireEvent.click(screen.getByTitle("Развернуть подэтапы"));
  expect(screen.getByText("Сварка")).toBeTruthy();
  fireEvent.click(screen.getByTitle("Свернуть подэтапы"));
  expect(screen.queryByText("Сварка")).toBeNull();
});
