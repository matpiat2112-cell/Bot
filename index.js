require("dotenv").config();
const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
  PermissionsBitField
} = require("discord.js");
const Database = require("better-sqlite3");

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error("Brakuje DISCORD_TOKEN, CLIENT_ID lub GUILD_ID w pliku .env");
  process.exit(1);
}

const TZ = process.env.TIMEZONE || "Europe/Warsaw";
const db = new Database("staff-time.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS shifts (
  user_id TEXT PRIMARY KEY, started_at INTEGER NOT NULL,
  last_check INTEGER NOT NULL, check_due INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly (
  user_id TEXT PRIMARY KEY, seconds INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS archives (
  id INTEGER PRIMARY KEY AUTOINCREMENT, week_start TEXT NOT NULL,
  user_id TEXT NOT NULL, seconds INTEGER NOT NULL, archived_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const now = () => Math.floor(Date.now() / 1000);
const fmt = s => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h} godz. ${m} min`;
};
const getSetting = key => db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value;
const setSetting = (key, value) => db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);

function weekKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(date);
  const vals = Object.fromEntries(parts.map(p => [p.type,p.value]));
  const local = new Date(`${vals.year}-${vals.month}-${vals.day}T12:00:00Z`);
  const day = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - day);
  return local.toISOString().slice(0,10);
}
function addWeekly(userId, seconds) {
  db.prepare(`INSERT INTO weekly(user_id,seconds) VALUES(?,?)
    ON CONFLICT(user_id) DO UPDATE SET seconds=seconds+excluded.seconds`).run(userId, seconds);
}
function roleAllowed(member) {
  return member.roles.cache.some(r => /moderator|moderatorzy|support|administrator|admin/i.test(r.name));
}
function roleName(member) {
  const role = member.roles.cache.find(r => /administrator|admin/i.test(r.name))
    || member.roles.cache.find(r => /support/i.test(r.name))
    || member.roles.cache.find(r => /moderator/i.test(r.name));
  return role?.name || "Pracownik";
}
async function dmCheck(userId) {
  try {
    const user = await client.users.fetch(userId);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("verify_shift").setLabel("ZWERYFIKUJ PRACĘ").setStyle(ButtonStyle.Success)
    );
    await user.send({ content: "Minęło 25 minut Twojej zmiany. Potwierdź, że nadal pracujesz — masz 5 minut.", components:[row] });
    return true;
  } catch { return false; }
}
async function endShift(userId, reset = false) {
  const shift = db.prepare("SELECT * FROM shifts WHERE user_id=?").get(userId);
  if (!shift) return;
  const elapsed = Math.max(0, now() - shift.started_at);
  db.prepare("DELETE FROM shifts WHERE user_id=?").run(userId);
  if (reset) db.prepare("DELETE FROM weekly WHERE user_id=?").run(userId);
  else addWeekly(userId, elapsed);
  try {
    const user = await client.users.fetch(userId);
    await user.send(reset
      ? "Zmiana zakończona: nie potwierdzono pracy w wyznaczonym czasie. Tygodniowy wynik został wyzerowany."
      : `Zmiana zakończona. Czas tej zmiany: ${fmt(elapsed)}.`);
  } catch {}
}
async function weeklyResetIfNeeded() {
  const key = weekKey();
  const previous = getSetting("week_key");
  if (!previous) { setSetting("week_key", key); return; }
  if (previous !== key) {
    const rows = db.prepare("SELECT user_id,seconds FROM weekly").all();
    const insert = db.prepare("INSERT INTO archives(week_start,user_id,seconds,archived_at) VALUES(?,?,?,?)");
    const tx = db.transaction(() => {
      for (const r of rows) insert.run(previous, r.user_id, r.seconds, now());
      db.prepare("DELETE FROM weekly").run();
      setSetting("week_key", key);
    });
    tx();
  }
}
async function tick() {
  await weeklyResetIfNeeded();
  const due = db.prepare("SELECT * FROM shifts WHERE check_due<=?").all(now());
  for (const s of due) {
    const ok = await dmCheck(s.user_id);
    if (!ok) {
      // If DMs are closed, do not silently terminate; retry in five minutes.
      db.prepare("UPDATE shifts SET check_due=? WHERE user_id=?").run(now()+300, s.user_id);
    } else {
      db.prepare("UPDATE shifts SET check_due=? WHERE user_id=?").run(now()+300, s.user_id);
      setTimeout(async () => {
        const current = db.prepare("SELECT * FROM shifts WHERE user_id=?").get(s.user_id);
        if (current && current.check_due <= now()+1 && current.last_check < s.check_due) {
          await endShift(s.user_id, true);
        }
      }, 5 * 60 * 1000);
    }
  }
}

const commands = [
  new SlashCommandBuilder().setName("setup-panel").setDescription("Publikuje panel rozpoczęcia i zakończenia zmiany."),
  new SlashCommandBuilder().setName("czas-pracy").setDescription("Pokazuje tygodniowy ranking czasu pracy.")
].map(c => c.toJSON());

client.once("ready", async () => {
  console.log(`Zalogowano jako ${client.user.tag}`);
  const rest = new REST({ version:"10" }).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  setInterval(tick, 30_000);
  await weeklyResetIfNeeded();
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (!interaction.inGuild()) return interaction.reply({content:"Ta komenda działa tylko na serwerze.",ephemeral:true});
      if (interaction.commandName === "setup-panel") {
        if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild))
          return interaction.reply({content:"Potrzebujesz uprawnienia Zarządzanie serwerem.",ephemeral:true});
        const embed = new EmbedBuilder().setTitle("ZABRZE RP — CZAS PRACY")
          .setDescription("Wybierz przycisk, aby rozpocząć lub zakończyć zmianę.")
          .setColor(0xC62828);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("start_shift").setLabel("START SHIFT").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId("end_shift").setLabel("END SHIFT").setStyle(ButtonStyle.Danger)
        );
        await interaction.channel.send({embeds:[embed],components:[row]});
        return interaction.reply({content:"Panel został opublikowany.",ephemeral:true});
      }
      if (interaction.commandName === "czas-pracy") {
        const rows = db.prepare("SELECT user_id,seconds FROM weekly ORDER BY seconds DESC LIMIT 20").all();
        const lines = await Promise.all(rows.map(async (r,i) => {
          let name = `<@${r.user_id}>`;
          try { name = (await interaction.guild.members.fetch(r.user_id)).displayName; } catch {}
          return `**${i+1}.** ${name} — ${fmt(r.seconds)}`;
        }));
        return interaction.reply({embeds:[new EmbedBuilder().setTitle("Tygodniowy ranking czasu pracy")
          .setDescription(lines.join("\n") || "Brak zapisanych wyników w tym tygodniu.")
          .setColor(0xC62828)]});
      }
    }
    if (interaction.isButton()) {
      const uid = interaction.user.id;
      if (interaction.customId === "start_shift") {
        const member = await interaction.guild.members.fetch(uid);
        if (!roleAllowed(member)) return interaction.reply({content:"Ta funkcja jest dostępna tylko dla moderatorów, supportu i administratorów.",ephemeral:true});
        if (db.prepare("SELECT 1 FROM shifts WHERE user_id=?").get(uid))
          return interaction.reply({content:"Masz już aktywną zmianę.",ephemeral:true});
        try { await interaction.user.send("Powiadomienia czasu pracy są aktywne. Otrzymasz wiadomość kontrolną co 25 minut."); }
        catch { return interaction.reply({content:"Włącz możliwość otrzymywania DM od członków serwera, a następnie spróbuj ponownie.",ephemeral:true}); }
        db.prepare("INSERT INTO shifts(user_id,started_at,last_check,check_due) VALUES(?,?,?,?)").run(uid,now(),now(),now()+25*60);
        return interaction.reply({content:"Zmiana rozpoczęta. Powodzenia!",ephemeral:true});
      }
      if (interaction.customId === "end_shift") {
        if (!db.prepare("SELECT 1 FROM shifts WHERE user_id=?").get(uid))
          return interaction.reply({content:"Nie masz aktywnej zmiany.",ephemeral:true});
        await endShift(uid, false);
        return interaction.reply({content:"Zmiana zakończona.",ephemeral:true});
      }
      if (interaction.customId === "verify_shift") {
        const shift = db.prepare("SELECT * FROM shifts WHERE user_id=?").get(uid);
        if (!shift) return interaction.reply({content:"Nie masz aktywnej zmiany.",ephemeral:true});
        db.prepare("UPDATE shifts SET last_check=?,check_due=? WHERE user_id=?").run(now(),now()+25*60,uid);
        return interaction.update({content:"Praca potwierdzona. Następna kontrola za 25 minut.",components:[]});
      }
    }
  } catch (err) {
    console.error(err);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred)
      await interaction.reply({content:"Wystąpił błąd. Sprawdź logi bota.",ephemeral:true}).catch(()=>{});
  }
});

client.login(DISCORD_TOKEN);
