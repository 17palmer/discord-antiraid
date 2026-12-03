# Discord Anti-Raid

Bot de protección para servidores de Discord. Detecta entradas masivas, permite activar un bloqueo temporal y aplica timeout a usuarios que envían demasiados mensajes seguidos.

## Requisitos

- Node.js 18.17 o superior.
- Un bot creado en el [Discord Developer Portal](https://discord.com/developers/applications).

## Instalación

1. Clona el repositorio:
   ```bash
   git clone https://github.com/17palmer/discord-antiraid.git
   cd discord-antiraid
   ```
2. Instala las dependencias:
   ```bash
   npm install
   ```
3. Copia `.env.example` a un archivo llamado `.env` y pega el token del bot en `DISCORD_TOKEN`.
4. Ajusta `config.json` si quieres cambiar los límites o configurar el canal de registros.
5. Activa los intents **Server Members Intent** y **Message Content Intent** en el Developer Portal.
6. Inicia el bot:
   ```bash
   npm start
   ```

## Comandos

- `!ping` — comprueba que el bot responde.
- `!antiraid on` — activa el bloqueo manual.
- `!antiraid off` — desactiva el bloqueo manual.

Los comandos de bloqueo requieren permisos de Administrador o Gestionar servidor.

## Permisos del bot

Concede los permisos necesarios para ver canales, enviar mensajes, gestionar roles/permisos de canales y moderar miembros. El rol del bot debe estar por encima de los miembros a los que deba aplicar timeout.

## Configuración

- `joinThreshold`: número de entradas que activa la detección de raid.
- `joinWindowMs`: ventana de tiempo para contar entradas (milisegundos).
- `spamThreshold`: mensajes que activan la detección de spam.
- `spamWindowMs`: ventana de tiempo para contar mensajes (milisegundos).
- `timeoutSeconds`: duración del timeout por spam.
- `logChannelId`: ID opcional del canal de registros.
- `lockdownChannelIds`: IDs de canales a bloquear. Si está vacío, intenta bloquear los canales de texto y anuncios del servidor.

## Importante

- **Nunca subas tu archivo `.env` ni compartas el token del bot.** Si se filtra, regenera el token desde Discord Developer Portal.
- Prueba el bot primero en un servidor privado.
- El desbloqueo establece el permiso `SendMessages` de @everyone en `null` en los canales afectados. Si tenías permisos manuales específicos, revísalos después del desbloqueo.
- La detección automática activa el bloqueo, pero no expulsa automáticamente a los nuevos miembros.
