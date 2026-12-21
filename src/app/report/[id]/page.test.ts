import { afterEach, expect, it, vi } from "vitest";
import { buildReportSnapshot } from "@/lib/report";
import { emptyLine } from "@/lib/workload";
import { getReportById } from "@/lib/db/server";
import SavedReport, { generateMetadata } from "./page";

vi.mock("@/lib/db/server", () => ({ getReportById: vi.fn() }));

const id = "b280aa71-fcdc-40e4-a1b3-b6576a287014";
const props = { params: Promise.resolve({ id }) };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("creates absolute social cards from the stored signed estimate only", async () => {
  vi.stubEnv("APP_URL", "https://example.org");
  const report = buildReportSnapshot([emptyLine("private-id")]);
  report.totals.annualSavings = -1200;
  vi.mocked(getReportById).mockResolvedValue(report);
  const metadata = await generateMetadata(props);
  const images = ["https://example.org/report/" + id + "/opengraph-image"];
  expect(metadata.openGraph).toMatchObject({ images, title: "$1,200 estimated annual extra cost" });
  expect(metadata.twitter).toMatchObject({ images, card: "summary_large_image" });
  expect(metadata.robots).toEqual({ index: false });
  expect(JSON.stringify(metadata)).not.toContain("private-id");
});

it("returns a missing report instead of rendering an empty dashboard", async () => {
  vi.mocked(getReportById).mockResolvedValue(null);
  await expect(SavedReport(props)).rejects.toThrow(/404/);
});

it("keeps storage failures separate from missing links", async () => {
  vi.mocked(getReportById).mockRejectedValue(new Error("offline"));
  await expect(SavedReport(props)).rejects.toThrow("offline");
});
