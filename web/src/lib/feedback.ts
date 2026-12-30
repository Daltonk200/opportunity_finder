export type Kind = "bug" | "idea" | "question";
export type Status = "open" | "planned" | "doing" | "done" | "declined";
export type Reply = { id: number; ticket_id: number; author_name: string; from_team: boolean; body: string; created_at: string };
export type Ticket = {
  id: number; owner: string; author_name: string; kind: Kind; title: string; body: string; page: string | null; device: string | null; status: Status;
  votes: number; unread_team: boolean; unread_author: boolean; created_at: string; updated_at: string;
};
export type TicketRow = Ticket & { mine: boolean; voted: boolean; shots: string[]; replies: Reply[] };
export const TICKET_COLUMNS = "id,owner,author_name,kind,title,body,page,device,status,votes,unread_team,unread_author,created_at,updated_at";
export const MAX_SHOTS = 3;

export const STATUSES: Status[] = ["open", "planned", "doing", "done", "declined"];
export const closed = (t: Ticket) => t.status === "done" || t.status === "declined";
export function statusLabel(kind: Kind, status: Status): string {
  if (status === "done") return kind === "bug" ? "Fixed" : kind === "question" ? "Answered" : "Added";
  return { open: "Received", planned: "Planned", doing: "In progress", declined: "Not now" }[status];
}

/** Shrinks a picture in the browser to a JPEG of at most 450 KB, which also drops its hidden data (place, phone). Returns base64. */
export async function shrink(file: Blob): Promise<string> {
  if (file.size > 30e6) throw new Error("This picture is too big. Use one under 30 MB.");
  const picture = await createImageBitmap(file).catch(() => { throw new Error("This file is not a picture we can open. Use a PNG or JPG screenshot."); });
  let scale = Math.min(1, 1800 / Math.max(picture.width, picture.height));
  try {
    for (let round = 0; round < 8; round++, scale *= 0.8) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = "#fff"; // JPEG has no transparency
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.7]) {
        const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        if (data && data.length * 0.75 <= 450_000) return data;
      }
    }
  } finally { picture.close(); }
  throw new Error("This picture could not be made small enough. Try a smaller screenshot.");
}
