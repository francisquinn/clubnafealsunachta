import { createTransport, CLUB_FROM, isEmailConfigured } from "./email";
import { createDeleteAccountToken } from "./auth";

export async function sendDeleteAccountEmail(email: string, memberId: string, origin: string): Promise<void> {
  if (!isEmailConfigured()) {
    throw new Error("Missing email configuration");
  }

  const url = `${origin}/confirm-delete-account?token=${encodeURIComponent(createDeleteAccountToken(memberId))}`;

  await createTransport().sendMail({
    from: CLUB_FROM,
    to: email,
    subject: "Confirm deleting your account",
    text: `We got a request to delete your Club na Fealsúnachta account. To go ahead, open this link and confirm:\n\n${url}\n\nThe link expires in 1 hour. If you didn't ask for this, you can ignore this email and nothing will be deleted.`,
  });
}
