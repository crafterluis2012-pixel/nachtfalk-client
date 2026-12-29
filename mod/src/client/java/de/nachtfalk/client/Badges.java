package de.nachtfalk.client;

import com.mojang.blaze3d.vertex.PoseStack;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import net.fabricmc.fabric.api.client.rendering.v1.RenderStateDataKey;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import net.minecraft.client.renderer.state.level.CameraRenderState;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FontDescription;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Avatar;
import net.minecraft.world.entity.EntityAttachment;
import net.minecraft.world.phys.Vec3;

/** Symbole links neben dem Namensschild von Spielern, die einen Creator-Code nutzen. */
public final class Badges {
	/** Creator-Code und sein Zeichen in assets/nachtfalk/font/badges.json. Ein neues Symbol braucht dort ein Bild und hier eine Zeile. */
	private static final Map<String, String> GLYPHS = Map.of("SMILEY", "\uE000");
	private static final FontDescription FONT = new FontDescription.Resource(Identifier.fromNamespaceAndPath(NachtfalkClient.ID, "badges"));
	private static final RenderStateDataKey<String> KEY = RenderStateDataKey.create(() -> "nachtfalk:badge");
	private static final int REFRESH_TICKS = 200;
	private static final int MAX_PLAYERS = 100;
	private static final float SCALE = 0.025f;

	private static volatile Map<UUID, String> codes = Map.of();
	private static int wait;

	private Badges() {}

	/** Fragt regelmäßig beim Launcher nach, welche sichtbaren Spieler einen Code nutzen. */
	static void tick(Minecraft client) {
		if (client.player == null || client.getConnection() == null) {
			codes = Map.of();
			wait = 0;
			return;
		}
		if (--wait > 0) return;
		wait = REFRESH_TICKS;
		UUID self = client.player.getUUID();
		Set<UUID> players = new LinkedHashSet<>();
		for (var info : client.getConnection().getOnlinePlayers()) {
			if (players.size() >= MAX_PLAYERS) break;
			if (!info.getProfile().id().equals(self)) players.add(info.getProfile().id());
		}
		request(self, players);
	}

	private static void request(UUID self, Collection<UUID> players) {
		NachtfalkClient.bridge().badges(self, players, found -> codes = found);
	}

	public static String codeOf(UUID player) {
		return codes.get(player);
	}

	/** Merkt sich beim Auslesen der Figur, welches Symbol sie trägt. */
	public static void extract(Avatar avatar, AvatarRenderState state, float partialTick) {
		String code = codes.get(avatar.getUUID());
		String glyph = code == null ? null : GLYPHS.get(code);
		// Verborgene Namen bleiben verborgen. Nur bei der eigenen Figur zeigt Minecraft nie einen Namen, dort erscheint das Symbol allein.
		boolean self = avatar == Minecraft.getInstance().player;
		if (glyph != null && state.nameTag == null && (!self || state.isInvisible)) glyph = null;
		if (glyph != null && state.nameTagAttachment == null) {
			state.nameTagAttachment = avatar.getAttachments().getNullable(EntityAttachment.NAME_TAG, 0, avatar.getYRot(partialTick));
		}
		state.setData(KEY, glyph);
	}

	public static void submit(AvatarRenderState state, PoseStack pose, SubmitNodeCollector collector, CameraRenderState camera) {
		String glyph = state.getData(KEY);
		Vec3 at = state.nameTagAttachment;
		if (glyph == null || at == null) return;
		Font font = Minecraft.getInstance().font;
		var text = Component.literal(glyph).withStyle(style -> style.withFont(FONT)).getVisualOrderText();
		// Steht unter dem Namen noch ein Punktestand, rückt der Name eine Zeile höher.
		float line = state.scoreText == null ? 0 : 9 * 1.15f * SCALE;
		// Links neben den Namen, mit etwas Abstand zum dunklen Schild. Ohne Namen steht das Symbol mittig.
		float x = state.nameTag == null ? -font.width(text) / 2f : -font.width(state.nameTag) / 2f - font.width(text) - 2;
		pose.pushPose();
		pose.translate(at.x, at.y + 0.5 + line, at.z);
		pose.rotate(camera.orientation);
		pose.scale(SCALE, -SCALE, SCALE);
		collector.submitText(pose, x, 0, text, false, Font.DisplayMode.NORMAL, state.lightCoords, 0xFFFFFFFF, 0, 0);
		pose.popPose();
	}
}
