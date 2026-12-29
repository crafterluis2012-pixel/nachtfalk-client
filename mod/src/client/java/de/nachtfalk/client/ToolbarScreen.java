package de.nachtfalk.client;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;

/** Leiste am unteren Rand: Anzeigen schalten, Browser und Soundboard öffnen, Musik steuern. Das Spiel läuft weiter. */
public final class ToolbarScreen extends Screen {
	private static final int HEIGHT = 58;
	private static final int GAP = 3;

	private volatile String message = "";
	private boolean wasConnected;
	private boolean couldControl;

	public ToolbarScreen() {
		super(Component.literal("Nachtfalk-Leiste"));
	}

	private int left() {
		return (width - barWidth()) / 2;
	}

	private int barWidth() {
		return Math.min(width, 480);
	}

	@Override
	protected void init() {
		HudConfig config = NachtfalkClient.config();
		LauncherBridge bridge = NachtfalkClient.bridge();
		int x = left() + 6;
		int space = barWidth() - 12;

		int y = height - HEIGHT + 16;
		int count = Hud.all().size();
		for (int i = 0; i < count; i++) {
			HudElementType type = Hud.all().get(i);
			HudConfig.Element element = config.elements.get(type);
			int from = x + i * (space + GAP) / count;
			int to = x + (i + 1) * (space + GAP) / count - GAP;
			addRenderableWidget(new Theme.ToggleButton(from, y, to - from, 18, shortLabel(type), type.label, () -> element.enabled, () -> element.enabled = !element.enabled));
		}

		wasConnected = bridge.state().connected();
		couldControl = bridge.state().canControl();
		boolean control = wasConnected && couldControl;
		y += 21;
		int unit = (space - GAP * 6) / 20;
		int at = x;
		at = button(at, y, unit * 4, "Browser", wasConnected, () -> bridge.openBrowser(this::report));
		at = button(at, y, unit * 4, "Sounds", wasConnected, () -> minecraft.gui.setScreen(new SoundScreen(this)));
		at = button(at, y, unit * 2, "|<", control, () -> bridge.spotify("previous", this::report));
		at = button(at, y, unit * 2, "> ||", control, () -> {
			LauncherBridge.Track track = bridge.state().track();
			bridge.spotify(track != null && track.playing() ? "pause" : "play", this::report);
		});
		at = button(at, y, unit * 2, ">|", control, () -> bridge.spotify("next", this::report));
		at = button(at, y, unit * 3, "HUD", true, () -> minecraft.gui.setScreen(new HudScreen(this)));
		addRenderableWidget(new Theme.FlatButton(at, y, x + space - at, 18, "Zu", true, this::onClose));
	}

	private int button(int x, int y, int width, String label, boolean active, Runnable action) {
		addRenderableWidget(new Theme.FlatButton(x, y, width, 18, label, false, action)).active = active;
		return x + width + GAP;
	}

	/** Acht Schalter nebeneinander brauchen kurze Namen. */
	private static String shortLabel(HudElementType type) {
		return switch (type) {
			case COORDS -> "XYZ";
			case CLOCK -> "Uhr";
			case CPS -> "Klicks";
			case SPOTIFY -> "Musik";
			default -> type.label;
		};
	}

	private void report(String text) {
		message = text;
	}

	@Override
	public void tick() {
		LauncherBridge.State state = NachtfalkClient.bridge().state();
		if (state.connected() != wasConnected || state.canControl() != couldControl) rebuildWidgets();
	}

	@Override
	public void extractBackground(GuiGraphicsExtractor gui) {
		// Bewusst ohne Abdunklung: Man sieht sofort, was ein Schalter bewirkt.
		int top = height - HEIGHT;
		gui.fill(left(), top, left() + barWidth(), height, Theme.PANEL);
		gui.fill(left(), top, left() + barWidth(), top + 1, NachtfalkClient.config().accent);
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor gui) {
		super.extractRenderState(gui);
		LauncherBridge.State state = NachtfalkClient.bridge().state();
		String status = !message.isEmpty() ? message
			: !state.connected() ? "Für Browser, Sounds und Musik muss der Launcher laufen."
			: state.track() != null ? state.track().title() + " - " + state.track().artist() : "";
		gui.text(font, "Nachtfalk", left() + 6, height - HEIGHT + 5, Theme.TEXT, false);
		String shown = font.plainSubstrByWidth(status, barWidth() - 24 - font.width("Nachtfalk"));
		gui.text(font, shown, left() + barWidth() - 6 - font.width(shown), height - HEIGHT + 5, Theme.MUTED, false);
	}

	@Override
	public boolean keyPressed(KeyEvent event) {
		// Dieselbe Taste schließt die Leiste wieder. Wiederholungen beim Gedrückthalten zählen nicht.
		if (NachtfalkClient.isToolbarKey(event)) {
			if (!event.repeat()) onClose();
			return true;
		}
		return super.keyPressed(event);
	}

	@Override
	public void onClose() {
		minecraft.gui.setScreen(null);
	}

	@Override
	public void removed() {
		NachtfalkClient.config().save();
	}

	@Override
	public boolean isPauseScreen() {
		return false;
	}
}
