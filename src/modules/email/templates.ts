export type EmailKind = "verification" | "password_reset" | "email_change" | "test";

/** Must stay identical for the same input: a retry with other text breaks Resend's duplicate check. */
export function render(kind: EmailKind, code: string): { subject: string; text: string } {
  switch (kind) {
    case "verification":
      return {
        subject: "Kode verifikasi email Anda",
        text: `Kode verifikasi Anda: ${code}\n\nMasukkan kode ini di aplikasi. Kode berlaku 10 menit.\n\nJika Anda tidak mendaftar, abaikan email ini.`,
      };
    case "password_reset":
      return {
        subject: "Kode reset password Anda",
        text: `Kode reset password Anda: ${code}\n\nMasukkan kode ini di aplikasi. Kode berlaku 10 menit. Jangan berikan kode ini kepada siapa pun.\n\nJika Anda tidak meminta reset password, abaikan email ini. Password Anda tidak berubah.`,
      };
    case "email_change":
      return {
        subject: "Kode konfirmasi email admin",
        text: `Kode konfirmasi Anda: ${code}\n\nMasukkan kode ini di panel admin untuk memakai alamat ini. Kode berlaku 10 menit.\n\nJika Anda tidak memintanya, abaikan email ini.`,
      };
    case "test":
      return { subject: "Email percobaan", text: "Provider email ini berfungsi. Email ini dikirim dari panel admin." };
  }
}
