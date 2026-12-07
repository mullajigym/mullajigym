import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Modal } from "./common";

export async function readBillFile(file: File) {
  if (
    !["image/jpeg", "image/png", "application/pdf"].includes(file.type) ||
    file.size === 0 ||
    file.size > 2097152
  )
    throw new Error("Choose a JPG, PNG or PDF bill up to 2 MB.");
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(new Error("Could not read this bill. Choose it again."));
    reader.readAsDataURL(file);
  });
  return {
    filename: file.name,
    mediaType: file.type as "image/jpeg" | "image/png" | "application/pdf",
    base64,
  };
}
export function ExpenseBill({ expenseId }: { expenseId: number }) {
  const info = trpc.gym.finances.billInfo.useQuery({ expenseId }),
    utils = trpc.useUtils();
  const upload = trpc.gym.finances.uploadBill.useMutation();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{
    url: string;
    name: string;
    type: string;
  } | null>(null);
  function close() {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  }
  return (
    <div className="gf-bill-actions">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        aria-label={`Bill for expense ${expenseId}`}
        hidden
        onChange={async e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file) return;
          if (
            info.data &&
            !confirm(
              "Replace the attached bill? Expense amounts and payment records will stay unchanged."
            )
          )
            return;
          try {
            await upload.mutateAsync({
              expenseId,
              ...(await readBillFile(file)),
              expectedHash: info.data?.sha256 ?? null,
            });
            await info.refetch();
            toast.success("Bill uploaded privately.");
          } catch (error) {
            toast.error((error as Error).message);
          }
        }}
      />
      <button
        className="gx-link"
        disabled={upload.isPending || info.isLoading || !!info.error}
        onClick={() => input.current?.click()}
      >
        {upload.isPending
          ? "Uploading bill…"
          : info.data
            ? "Replace bill"
            : "Upload bill"}
      </button>
      {info.error && (
        <small role="alert">
          Could not load bill details. Refresh to try again.
        </small>
      )}
      {info.data && (
        <button
          className="gx-link"
          onClick={async () => {
            try {
              const bill = await utils.gym.finances.readBill.fetch({
                expenseId,
              });
              if (!bill?.base64) throw new Error("Bill unavailable.");
              const bytes = Uint8Array.from(atob(bill.base64), c =>
                c.charCodeAt(0)
              );
              setPreview({
                url: URL.createObjectURL(
                  new Blob([bytes], { type: bill.mediaType })
                ),
                name: bill.filename,
                type: bill.mediaType,
              });
            } catch (error) {
              toast.error((error as Error).message);
            }
          }}
        >
          View bill · {info.data.filename}
        </button>
      )}
      {preview && (
        <Modal title={preview.name} onClose={close}>
          {preview.type.startsWith("image/") ? (
            <img
              src={preview.url}
              alt="Uploaded expense bill"
              style={{
                maxWidth: "100%",
                maxHeight: "65vh",
                objectFit: "contain",
              }}
            />
          ) : (
            <iframe
              title="Expense bill PDF"
              src={preview.url}
              sandbox=""
              style={{ width: "100%", height: "60vh", border: 0 }}
            />
          )}
          <a className="gx-btn" href={preview.url} download={preview.name}>
            Download bill
          </a>
        </Modal>
      )}
    </div>
  );
}
