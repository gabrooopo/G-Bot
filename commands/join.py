import discord
from discord import app_commands

from core.log import log, who


@app_commands.command(name="join", description="يدخل البوت للروم الصوتي مالتك")
@app_commands.guild_only()
async def join(interaction: discord.Interaction):
    voice = interaction.user.voice
    if voice is None or voice.channel is None:
        await interaction.response.send_message(
            "enter a voice channel first!", ephemeral=True
        )
        return

    await interaction.response.defer()  # connecting can take more than 3 seconds

    channel = voice.channel
    vc = interaction.guild.voice_client
    try:
        if vc is not None:
            await vc.move_to(channel)
        else:
            await channel.connect()
    except RuntimeError:
        # discord.py raises this when PyNaCl is missing
        await interaction.followup.send("voice needs PyNaCl: pip install PyNaCl")
        return

    log("BOT", f"joined voice channel {channel.name} for {who(interaction.user)}")
    await interaction.followup.send(f"دخلت **{channel.name}** ✅")


async def setup(bot):
    bot.tree.add_command(join)
