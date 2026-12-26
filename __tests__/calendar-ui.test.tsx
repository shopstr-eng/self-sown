import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Visitor } from "@/components/calendar/visitor";
import { Editor } from "@/components/calendar/editor";
import { seriesSchema, expand, designSchema } from "@/utils/calendar/model";
import { renderToString } from "react-dom/server";
const seller = "a".repeat(64);
const series = seriesSchema.parse({
  id: "tour",
  title: "Berry picking",
  location: "South field",
  capacity: 3,
  start: "2030-05-05T10:00",
  end: "2030-05-05T12:00",
  zone: "Europe/Paris",
  questions: [{ label: "Name", required: true }],
});
const data = {
  series: [series],
  design: designSchema.parse({}),
  slots: expand(series, 0),
  version: 1,
  bookings: [],
  pending: [],
  email: true,
  sms: false,
};
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = jest.fn();
});
test("server-rendered event and a guest booking with private management", async () => {
  const call = jest.fn(async (action: string) =>
    action === "book"
      ? { booking: { ...data.slots[0], offsets: [], contact: "" } }
      : data
  );
  const ui = <Visitor seller={seller} initial={data} call={call} />;
  expect(renderToString(ui)).toContain("Berry picking");
  render(ui);
  fireEvent.click(screen.getByText(/Book ·/));
  fireEvent.change(screen.getByLabelText("Name *"), {
    target: { value: "Guest" },
  });
  fireEvent.click(screen.getByText("Confirm booking"));
  await screen.findByText(/Confirmed ·/);
  expect(call).toHaveBeenCalledWith(
    "book",
    expect.objectContaining({
      token: expect.stringMatching(/^[a-f0-9]{64}$/),
      answers: ["Guest"],
    })
  );
  expect(screen.getByLabelText("Private booking link")).toBeTruthy();
});
test("shared mobile/web seller editor previews a change before saving", async () => {
  const call = jest.fn(async () => data);
  render(<Editor seller={seller} call={call} />);
  fireEvent.click(await screen.findByText("Edit event / series"));
  fireEvent.change(screen.getByLabelText("Event title"), {
    target: { value: "Market day" },
  });
  fireEvent.click(screen.getByText("Preview"));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      "preview",
      expect.objectContaining({
        series: [expect.objectContaining({ title: "Market day" })],
      })
    )
  );
  await screen.findByText(/Preview only/);
  fireEvent.click(screen.getByText("Save event"));
  await screen.findByText("Calendar saved.");
});
const click = async (label: string) =>
  fireEvent.click(await screen.findByText(label));
test("seller cancellations require a second click on mobile and web", async () => {
  const call = jest.fn(async () => ({
    ...data,
    bookings: [{ ...data.slots[0], answers: [], id: "b" }],
  }));
  render(<Editor seller={seller} call={call} />);
  await click("Cancel reservation");
  expect(call).toHaveBeenCalledTimes(1);
  await click("Cancel reservation");
  await screen.findByText("Cancelled.");
  expect(call).toHaveBeenCalledWith("cancelBooking", { id: "b" });
  await click("Edit event / series");
  await click("Cancel series");
  await click("Go back");
  expect(call).toHaveBeenCalledTimes(2);
  await click("Cancel series");
  await click("Cancel series");
  await screen.findByText("Calendar saved.");
  expect(call).toHaveBeenCalledWith(
    "save",
    expect.objectContaining({ series: [] })
  );
  await click("Edit date");
  await click("Cancel date");
  await click("Cancel date");
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      "save",
      expect.objectContaining({
        series: [expect.objectContaining({ exceptions: { 0: null } })],
      })
    )
  );
});
test("visitor confirms cancellation and explicitly opts into a public RSVP without randomUUID", async () => {
  const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  Object.defineProperty(crypto, "randomUUID", {
    value: undefined,
    configurable: true,
  });
  try {
    const call = jest.fn(async (action: string) =>
      action === "list"
        ? data
        : {
            booking: {
              ...data.slots[0],
              contact: "",
              offsets: [],
              cancelled: action === "cancel",
            },
          }
    );
    render(
      <Visitor seller={seller} canSign access={"b".repeat(64)} call={call} />
    );
    await click("Cancel reservation");
    await click("Cancel reservation");
    await screen.findByText(/Cancelled ·/);
    await click("Public RSVP");
    expect(call).not.toHaveBeenCalledWith("rsvp", expect.anything());
    await click("Publish attendance");
    await screen.findByText("Public RSVP published.");
    expect(call).toHaveBeenCalledWith("rsvp", {
      templates: [expect.objectContaining({ kind: 31925 })],
    });
  } finally {
    if (original) Object.defineProperty(crypto, "randomUUID", original);
    else Reflect.deleteProperty(crypto, "randomUUID");
  }
});
