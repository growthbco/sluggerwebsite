/** Same print vendor as roster notifications. An explicitly empty setting disables pings. */
export function designerDiscordUserId(): string | null {
  const id = (process.env.DISCORD_DESIGNER_USER_ID ?? "1257751481700843531").trim();
  return /^\d{15,20}$/.test(id) ? id : null;
}
