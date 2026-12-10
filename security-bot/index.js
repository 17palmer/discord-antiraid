import 'dotenv/config';
import fs from 'fs';
import {
  Client, GatewayIntentBits, PermissionFlagsBits as P, SlashCommandBuilder,
  EmbedBuilder, REST, Routes, Events,
} from 'discord.js';

// ───────── Configuración ─────────
const CFG = {
  minAccountAgeDays: 7,                                  // expulsa cuentas más nuevas que esto
  spam: { messages: 6, seconds: 5, timeoutMin: 10 },     // 6 mensajes en 5 s → timeout
  maxMentions: 5,                                        // menciones por mensaje
  blockInvites: true,                                    // borra invitaciones a otros servidores
  raid: { joins: 6, seconds: 10, lockdownMin: 10 },      // 6 entradas en 10 s → modo antiraid
  exemptRoles: (process.env.EXEMPT_ROLE_IDS || '').split(',').filter(Boolean),
};
const INVITE = /(discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/i;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
  ],
});

// ───────── Utilidades ─────────
const DB = 'warns.json';
const load = () => (fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {});
const save = (d) => fs.writeFileSync(DB, JSON.stringify(d, null, 2));

async function log(guild, title, desc, color = 0x7c3aed) {
  const ch = process.env.LOG_CHANNEL_ID && guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
  if (ch) ch.send({ embeds: [new EmbedBuilder().setTitle(title).setDescription(desc).setColor(color).setTimestamp()] }).catch(() => {});
}
const isExempt = (m) =>
  m.permissions.has(P.ManageMessages) || m.roles.cache.some((r) => CFG.exemptRoles.includes(r.id));

// ───────── Antispam, invitaciones y menciones masivas ─────────
const hits = new Map();
client.on(Events.MessageCreate, async (msg) => {
  if (!msg.guild || msg.author.bot || !msg.member || isExempt(msg.member)) return;

  let reason = null;
  if (CFG.blockInvites && INVITE.test(msg.content)) reason = 'Invitación a otro servidor';
  else if (msg.mentions.users.size + msg.mentions.roles.size > CFG.maxMentions) reason = 'Menciones masivas';
  else {
    const now = Date.now();
    const list = (hits.get(msg.author.id) || []).filter((t) => now - t < CFG.spam.seconds * 1000);
    list.push(now);
    hits.set(msg.author.id, list);
    if (list.length >= CFG.spam.messages) { reason = 'Spam'; hits.delete(msg.author.id); }
  }
  if (!reason) return;

  await msg.delete().catch(() => {});
  if (msg.member.moderatable) {
    await msg.member.timeout(CFG.spam.timeoutMin * 60_000, `Automod: ${reason}`).catch(() => {});
  }
  log(msg.guild, 'Automod', `**${msg.author.tag}** (${msg.author.id}) en ${msg.channel}\nMotivo: ${reason}`, 0xef4444);
});

// ───────── Antiraid y verificación de cuentas nuevas ─────────
let joins = [];
let raidUntil = 0;
client.on(Events.GuildMemberAdd, async (member) => {
  const now = Date.now();
  joins = joins.filter((t) => now - t < CFG.raid.seconds * 1000);
  joins.push(now);

  if (joins.length >= CFG.raid.joins && now > raidUntil) {
    raidUntil = now + CFG.raid.lockdownMin * 60_000;
    log(member.guild, '🚨 Posible raid', `Modo antiraid activo ${CFG.raid.lockdownMin} min. Los nuevos miembros serán expulsados.`, 0xef4444);
  }
  const ageDays = (now - member.user.createdTimestamp) / 86_400_000;
  const why = now < raidUntil ? 'Modo antiraid activo' : ageDays < CFG.minAccountAgeDays ? `Cuenta de ${ageDays.toFixed(1)} días` : null;
  if (why && member.kickable) {
    await member.send(`Has sido expulsado de **${member.guild.name}**: ${why}. Puedes volver a intentarlo más tarde.`).catch(() => {});
    await member.kick(`Seguridad: ${why}`).catch(() => {});
    log(member.guild, 'Expulsión automática', `**${member.user.tag}** (${member.id})\nMotivo: ${why}`, 0xf59e0b);
  }
});

// ───────── Comandos ─────────
const user = (o) => o.addUserOption((x) => x.setName('usuario').setDescription('Usuario').setRequired(true));
const reasonOpt = (o) => o.addStringOption((x) => x.setName('motivo').setDescription('Motivo'));
const cmd = (n, d, perm) => new SlashCommandBuilder().setName(n).setDescription(d).setDefaultMemberPermissions(perm).setDMPermission(false);

const commands = [
  reasonOpt(user(cmd('warn', 'Avisa a un usuario', P.ModerateMembers))),
  user(cmd('warnings', 'Muestra los avisos de un usuario', P.ModerateMembers)),
  reasonOpt(user(cmd('timeout', 'Silencia a un usuario', P.ModerateMembers)).addIntegerOption((x) => x.setName('minutos').setDescription('Duración').setMinValue(1).setMaxValue(40320).setRequired(true))),
  reasonOpt(user(cmd('kick', 'Expulsa a un usuario', P.KickMembers))),
  reasonOpt(user(cmd('ban', 'Banea a un usuario', P.BanMembers))),
  cmd('purge', 'Borra mensajes recientes', P.ManageMessages).addIntegerOption((x) => x.setName('cantidad').setDescription('1-100').setMinValue(1).setMaxValue(100).setRequired(true)),
  cmd('lock', 'Bloquea este canal', P.ManageChannels),
  cmd('unlock', 'Desbloquea este canal', P.ManageChannels),
].map((c) => c.toJSON());

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand()) return;
  const reason = i.options.getString('motivo') || 'Sin motivo';
  const target = i.options.getMember('usuario');
  const reply = (t) => i.reply({ content: t, ephemeral: true });

  // Evita sancionar a quien tiene más rango que el moderador o que el bot
  const checkTarget = (action) => {
    if (!target) return 'Ese usuario no está en el servidor.';
    if (target.id === i.user.id) return 'No puedes hacerlo contigo mismo.';
    if (i.guild.ownerId !== i.user.id && target.roles.highest.position >= i.member.roles.highest.position) return 'Su rol es igual o superior al tuyo.';
    if (!target[action]) return 'No tengo permisos o rango suficiente sobre ese usuario.';
    return null;
  };

  try {
    switch (i.commandName) {
      case 'warn': {
        const err = checkTarget('moderatable'); if (err) return reply(err);
        const db = load(); const k = `${i.guild.id}:${target.id}`;
        (db[k] ||= []).push({ reason, by: i.user.id, at: new Date().toISOString() }); save(db);
        await target.send(`Has recibido un aviso en **${i.guild.name}**: ${reason}`).catch(() => {});
        log(i.guild, 'Aviso', `${target} avisado por ${i.user}\nMotivo: ${reason}\nTotal: ${db[k].length}`);
        return reply(`Aviso registrado (${db[k].length} en total).`);
      }
      case 'warnings': {
        const w = load()[`${i.guild.id}:${i.options.getUser('usuario').id}`] || [];
        return reply(w.length ? w.map((x, n) => `${n + 1}. ${x.reason} (${x.at.slice(0, 10)})`).join('\n') : 'Sin avisos.');
      }
      case 'timeout': {
        const err = checkTarget('moderatable'); if (err) return reply(err);
        const min = i.options.getInteger('minutos');
        await target.timeout(min * 60_000, reason);
        log(i.guild, 'Timeout', `${target} silenciado ${min} min por ${i.user}\nMotivo: ${reason}`);
        return reply('Usuario silenciado.');
      }
      case 'kick': {
        const err = checkTarget('kickable'); if (err) return reply(err);
        await target.kick(reason);
        log(i.guild, 'Expulsión', `${target.user.tag} expulsado por ${i.user}\nMotivo: ${reason}`, 0xf59e0b);
        return reply('Usuario expulsado.');
      }
      case 'ban': {
        const err = checkTarget('bannable'); if (err) return reply(err);
        await target.ban({ reason, deleteMessageSeconds: 86_400 });
        log(i.guild, 'Ban', `${target.user.tag} baneado por ${i.user}\nMotivo: ${reason}`, 0xef4444);
        return reply('Usuario baneado.');
      }
      case 'purge': {
        const done = await i.channel.bulkDelete(i.options.getInteger('cantidad'), true);
        log(i.guild, 'Purge', `${i.user} borró ${done.size} mensajes en ${i.channel}`);
        return reply(`Borrados ${done.size} mensajes (Discord no permite borrar los de más de 14 días).`);
      }
      case 'lock':
      case 'unlock': {
        const lock = i.commandName === 'lock';
        await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: lock ? false : null });
        log(i.guild, lock ? 'Canal bloqueado' : 'Canal desbloqueado', `${i.channel} por ${i.user}`);
        return i.reply(lock ? '🔒 Canal bloqueado.' : '🔓 Canal desbloqueado.');
      }
    }
  } catch (e) {
    console.error(e);
    if (!i.replied) reply('No he podido completar la acción. Revisa mis permisos.');
  }
});

// ───────── Arranque ─────────
client.once(Events.ClientReady, async (c) => {
  const rest = new REST().setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: commands });
  console.log(`Bot listo como ${c.user.tag}`);
});
client.login(process.env.DISCORD_TOKEN);
