require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  ChannelType,
} = require("discord.js");
const config = require("./config.json");

if (!process.env.DISCORD_TOKEN) {
  console.error("Falta DISCORD_TOKEN. Crea un archivo .env; consulta .env.example.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const joins = new Map();
const recentMessages = new Map();
const lockedGuilds = new Set();

function isModerator(member) {
  return member.permissions.has(PermissionsBitField.Flags.Administrator) ||
    member.permissions.has(PermissionsBitField.Flags.ManageGuild);
}

async function sendLog(guild, message) {
  if (!config.logChannelId) return;
  const channel = guild.channels.cache.get(config.logChannelId);
  if (channel?.isTextBased()) {
    await channel.send({ content: message }).catch(() => {});
  }
}

async function enableLockdown(guild, reason) {
  if (lockedGuilds.has(guild.id)) return;
  lockedGuilds.add(guild.id);
  await sendLog(guild, `🚨 **ANTI-RAID:** bloqueo activado. Motivo: ${reason}`);
  const targets = config.lockdownChannelIds?.length
    ? config.lockdownChannelIds.map(id => guild.channels.cache.get(id)).filter(Boolean)
    : guild.channels.cache.filter(c =>
        c.type === ChannelType.GuildText ||
        c.type === ChannelType.GuildAnnouncement
      ).toJSON();

  for (const channel of targets) {
    if (!channel?.permissionOverwrites) continue;
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: false,
    }, { reason: "Anti-raid: bloqueo temporal" }).catch(() => {});
  }
}

async function disableLockdown(guild) {
  if (!lockedGuilds.has(guild.id)) return;
  const targets = config.lockdownChannelIds?.length
    ? config.lockdownChannelIds.map(id => guild.channels.cache.get(id)).filter(Boolean)
    : guild.channels.cache.filter(c =>
        c.type === ChannelType.GuildText ||
        c.type === ChannelType.GuildAnnouncement
      ).toJSON();

  for (const channel of targets) {
    if (!channel?.permissionOverwrites) continue;
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: null,
    }, { reason: "Anti-raid: fin del bloqueo temporal" }).catch(() => {});
  }
  lockedGuilds.delete(guild.id);
  await sendLog(guild, "🔓 **ANTI-RAID:** bloqueo desactivado. Revisa los permisos de los canales si tenías restricciones manuales.");
}

client.once("ready", () => {
  console.log(`✅ Anti-Raid conectado como ${client.user.tag}`);
});

client.on("guildMemberAdd", async member => {
  const now = Date.now();
  const windowMs = config.joinWindowMs || 10000;
  const timestamps = (joins.get(member.guild.id) || []).filter(t => now - t < windowMs);
  timestamps.push(now);
  joins.set(member.guild.id, timestamps);

  if (timestamps.length >= (config.joinThreshold || 8)) {
    await enableLockdown(member.guild, `${timestamps.length} entradas en ${windowMs / 1000} segundos`);
  }
});

client.on("messageCreate", async message => {
  if (!message.guild || message.author.bot || !message.member) return;

  const prefix = config.prefix || "!";
  if (message.content.startsWith(prefix)) {
    const [command, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
    if (command === "ping") return message.reply("🏓 Pong!");
    if (command === "antiraid") {
      if (!isModerator(message.member)) {
        return message.reply("❌ Necesitas permisos de Administrador o Gestionar servidor.");
      }
      const action = args[0]?.toLowerCase();
      if (action === "on") {
        await enableLockdown(message.guild, "activado manualmente por un moderador");
        return message.reply("🔒 Bloqueo activado.");
      }
      if (action === "off") {
        await disableLockdown(message.guild);
        return message.reply("🔓 Bloqueo desactivado.");
      }
      return message.reply("Uso: `!antiraid on` o `!antiraid off`.");
    }
  }

  const now = Date.now();
  const key = `${message.guild.id}:${message.author.id}`;
  const windowMs = config.spamWindowMs || 7000;
  const timestamps = (recentMessages.get(key) || []).filter(t => now - t < windowMs);
  timestamps.push(now);
  recentMessages.set(key, timestamps);

  if (timestamps.length >= (config.spamThreshold || 6)) {
    const duration = config.timeoutSeconds || 60;
    if (message.member.moderatable) {
      await message.member.timeout(duration * 1000, "Anti-spam: demasiados mensajes en poco tiempo")
        .then(() => sendLog(message.guild, `⏱️ ${message.author.tag} ha recibido timeout por spam (${duration}s).`))
        .catch(() => {});
    }
    recentMessages.delete(key);
  }
});

client.on("error", error => console.error("Discord client error:", error));
process.on("unhandledRejection", error => console.error("Unhandled rejection:", error));

client.login(process.env.DISCORD_TOKEN);
