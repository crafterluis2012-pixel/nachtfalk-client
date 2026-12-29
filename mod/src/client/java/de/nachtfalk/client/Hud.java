package de.nachtfalk.client;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElement;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.multiplayer.PlayerInfo;
import net.minecraft.client.multiplayer.ServerData;

/** Zeichnet die Anzeigen im Spiel und im Editor. */
public final class Hud implements HudElement {
	private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");
	private static final int PAD = 3;
	private static final int KEY = 18;
	private static final int BOX = 0xA60A100E;

	public record Bounds(int x, int y, int width, int height) {
		public boolean contains(double px, double py) {
			return px >= x && py >= y && px < x + width && py < y + height;
		}
	}

	private final Minecraft client = Minecraft.getInstance();
	private final ClickCounter left = new ClickCounter();
	private final ClickCounter right = new ClickCounter();

	@Override
	public void update(DeltaTracker delta) {
		left.sample(client.options.keyAttack.isDown());
		right.sample(client.options.keyUse.isDown());
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor gui) {
		if (client.debugEntries.isOverlayVisible() || client.gui.screen() instanceof HudScreen) return;
		HudConfig config = NachtfalkClient.config();
		config.elements.forEach((type, element) -> {
			if (element.enabled) draw(gui, type, false);
		});
	}

	/** Position und Größe in Bildschirmpunkten; Anzeigen bleiben immer ganz im Bild. */
	public Bounds bounds(HudElementType type, int screenWidth, int screenHeight, boolean sample) {
		HudConfig config = NachtfalkClient.config();
		HudConfig.Element element = config.elements.get(type);
		int width;
		int height;
		if (type == HudElementType.KEYSTROKES) {
			width = KEY * 3 + 4;
			height = KEY * 3 + 4;
		} else {
			String text = text(type, sample);
			if (text.isEmpty()) return new Bounds(0, 0, 0, 0);
			width = client.font.width(text) + PAD * 2 + 1;
			height = client.font.lineHeight + PAD * 2 - 1;
		}
		width = Math.round(width * config.scale);
		height = Math.round(height * config.scale);
		int x = Math.max(0, Math.min(Math.round(element.x * screenWidth), screenWidth - width));
		int y = Math.max(0, Math.min(Math.round(element.y * screenHeight), screenHeight - height));
		return new Bounds(x, y, width, height);
	}

	public void draw(GuiGraphicsExtractor gui, HudElementType type, boolean sample) {
		Bounds bounds = bounds(type, gui.guiWidth(), gui.guiHeight(), sample);
		if (bounds.width() == 0) return;
		HudConfig config = NachtfalkClient.config();
		Font font = client.font;
		gui.pose().pushMatrix();
		gui.pose().translate(bounds.x(), bounds.y());
		gui.pose().scale(config.scale, config.scale);
		if (type == HudElementType.KEYSTROKES) {
			drawKeys(gui, config);
		} else {
			String text = text(type, sample);
			int width = font.width(text) + PAD * 2 + 1;
			int height = font.lineHeight + PAD * 2 - 1;
			if (config.background) {
				gui.fill(0, 0, width, height, BOX);
				gui.fill(0, 0, 1, height, config.accent);
			}
			gui.text(font, text, PAD + 1, PAD, 0xFFFFFFFF, config.textShadow);
		}
		gui.pose().popMatrix();
	}

	private void drawKeys(GuiGraphicsExtractor gui, HudConfig config) {
		int step = KEY + 2;
		drawKey(gui, config, client.options.keyUp, step, 0, KEY);
		drawKey(gui, config, client.options.keyLeft, 0, step, KEY);
		drawKey(gui, config, client.options.keyDown, step, step, KEY);
		drawKey(gui, config, client.options.keyRight, step * 2, step, KEY);
		drawKey(gui, config, client.options.keyJump, 0, step * 2, KEY * 3 + 4);
	}

	private void drawKey(GuiGraphicsExtractor gui, HudConfig config, KeyMapping key, int x, int y, int width) {
		boolean down = key.isDown();
		if (config.background || down) gui.fill(x, y, x + width, y + KEY, down ? config.accent : BOX);
		String name = key == client.options.keyJump ? "-----" : key.getTranslatedKeyMessage().getString();
		if (client.font.width(name) > width - 2) name = name.substring(0, 1);
		gui.text(client.font, name, x + (width - client.font.width(name)) / 2, y + 5, down ? 0xFF0D1412 : 0xFFFFFFFF, config.textShadow && !down);
	}

	/** Text der Anzeige; leer, wenn es gerade nichts zu zeigen gibt. Im Editor stehen dann Beispielwerte. */
	private String text(HudElementType type, boolean sample) {
		String text = switch (type) {
			case FPS -> client.getFps() + " FPS";
			case PING -> ping();
			case COORDS -> client.player == null ? "" : String.format(Locale.ROOT, "XYZ %d / %d / %d",
				(int) Math.floor(client.player.getX()), (int) Math.floor(client.player.getY()), (int) Math.floor(client.player.getZ()));
			case CLOCK -> LocalTime.now().format(TIME);
			case CPS -> left.perSecond() + " | " + right.perSecond() + " CPS";
			case SERVER -> {
				ServerData server = client.getCurrentServer();
				yield server == null ? "" : server.ip;
			}
			case SPOTIFY -> {
				LauncherBridge.Track track = NachtfalkClient.bridge().state().track();
				yield track == null || !track.playing() ? "" : shorten(track.title() + " - " + track.artist());
			}
			case KEYSTROKES -> "";
		};
		if (!text.isEmpty() || !sample) return text;
		return switch (type) {
			case PING -> "23 ms";
			case SERVER -> "mein-server.de";
			case SPOTIFY -> "Songtitel - Künstler";
			default -> type.label;
		};
	}

	private String ping() {
		// Im Einzelspieler gibt es keine Verbindung, deren Laufzeit man messen könnte.
		if (client.player == null || client.getConnection() == null || client.getCurrentServer() == null) return "";
		PlayerInfo info = client.getConnection().getPlayerInfo(client.player.getUUID());
		return info == null ? "" : info.getLatency() + " ms";
	}

	private static String shorten(String text) {
		return text.length() > 38 ? text.substring(0, 37) + "…" : text;
	}

	/** Zählt Tastendrücke der letzten Sekunde. */
	private static final class ClickCounter {
		private final Deque<Long> clicks = new ArrayDeque<>();
		private boolean wasDown;

		void sample(boolean down) {
			if (down && !wasDown) clicks.add(System.nanoTime());
			wasDown = down;
			perSecond();
		}

		int perSecond() {
			long limit = System.nanoTime() - 1_000_000_000L;
			while (!clicks.isEmpty() && clicks.peek() < limit) clicks.poll();
			return clicks.size();
		}
	}

	static List<HudElementType> all() {
		return List.of(HudElementType.values());
	}
}
