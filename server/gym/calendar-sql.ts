import { sql, type SQLWrapper } from "drizzle-orm";
export function visitInIstMonth(checkIn: SQLWrapper, month: string) {
  return process.env.DATABASE_URL?.startsWith("postgres")
    ? sql`to_char(${checkIn} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = ${month}`
    : sql`DATE_FORMAT(DATE_ADD(${checkIn}, INTERVAL 330 MINUTE), '%Y-%m') = ${month}`;
}
