// u/0 固定だと複数アカウントでログインしている場合に別アカウントを開くため authuser で指定する
export function gmailMessageUrl(messageId: string, email: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#all/${encodeURIComponent(messageId)}`;
}
