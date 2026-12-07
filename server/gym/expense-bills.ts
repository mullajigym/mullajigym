import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getPool } from "../postgres/db";

// Additive private document storage in the existing database; no new storage service or public file URLs.
export const expenseBillSchema = `CREATE TABLE IF NOT EXISTS gym_expense_bills (
  expense_id integer PRIMARY KEY REFERENCES gym_expenses(id) ON DELETE CASCADE,
  filename varchar(180) NOT NULL, media_type varchar(30) NOT NULL,
  content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 2097152),
  sha256 varchar(64) NOT NULL, uploaded_by integer NOT NULL REFERENCES gym_accounts(id),
  uploaded_at timestamptz NOT NULL DEFAULT now()
)`;
export const billInput = z
  .object({
    expenseId: z.number().int().positive(),
    filename: z
      .string()
      .trim()
      .min(1)
      .max(180)
      .refine(
        v =>
          !/[/\\]/.test(v) &&
          [...v].every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
      ),
    mediaType: z.enum(["image/jpeg", "image/png", "application/pdf"]),
    base64: z
      .string()
      .min(4)
      .max(2796204)
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
      ),
    expectedHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
  })
  .strict();
export function decodeBill(input: z.infer<typeof billInput>) {
  const content = Buffer.from(input.base64, "base64");
  const matches =
    input.mediaType === "application/pdf"
      ? content.subarray(0, 5).toString() === "%PDF-"
      : input.mediaType === "image/png"
        ? content
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : content[0] === 255 && content[1] === 216 && content[2] === 255;
  if (!content.length || content.length > 2097152 || !matches)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Upload a genuine JPG, PNG or PDF bill up to 2 MB.",
    });
  return { content, hash: createHash("sha256").update(content).digest("hex") };
}
export async function billInfo(expenseId: number, includeContent = false) {
  const pool = await getPool();
  const row = (
    await pool.query(
      `SELECT filename,media_type,sha256,uploaded_at,octet_length(content) size${includeContent ? ",content" : ""} FROM gym_expense_bills WHERE expense_id=$1`,
      [expenseId]
    )
  ).rows[0];
  if (!row) return null;
  return {
    filename: row.filename,
    mediaType: row.media_type,
    sha256: row.sha256,
    size: row.size,
    uploadedAt: row.uploaded_at.toISOString(),
    ...(includeContent ? { base64: row.content.toString("base64") } : {}),
  };
}
export async function uploadBill(
  accountId: number,
  input: z.infer<typeof billInput>
) {
  const { content, hash } = decodeBill(input),
    pool = await getPool(),
    tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    if (
      !(
        await tx.query("SELECT id FROM gym_expenses WHERE id=$1 FOR UPDATE", [
          input.expenseId,
        ])
      ).rowCount
    )
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Expense not found. Save the expense first.",
      });
    const old = (
      await tx.query(
        "SELECT sha256,filename FROM gym_expense_bills WHERE expense_id=$1",
        [input.expenseId]
      )
    ).rows[0];
    if (old?.sha256 === hash && old.filename === input.filename) {
      await tx.query("COMMIT");
      return { sha256: hash };
    }
    if ((old?.sha256 ?? null) !== input.expectedHash)
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "The bill changed on another device. Refresh before replacing it.",
      });
    await tx.query(
      `INSERT INTO gym_expense_bills(expense_id,filename,media_type,content,sha256,uploaded_by)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(expense_id) DO UPDATE SET filename=EXCLUDED.filename,media_type=EXCLUDED.media_type,content=EXCLUDED.content,sha256=EXCLUDED.sha256,uploaded_by=EXCLUDED.uploaded_by,uploaded_at=now()`,
      [
        input.expenseId,
        input.filename,
        input.mediaType,
        content,
        hash,
        accountId,
      ]
    );
    await tx.query(
      "INSERT INTO gym_management_audit(actor_id,action,entity_type,entity_id,details,created_at) VALUES($1,'upload-expense-bill','expense',$2,$3,now())",
      [
        accountId,
        input.expenseId,
        JSON.stringify({
          filename: input.filename,
          sha256: hash,
          size: content.length,
          replacedHash: old?.sha256 ?? null,
        }),
      ]
    );
    await tx.query("COMMIT");
    return { sha256: hash };
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}
