package de.nachtfalk.client;

import java.util.Locale;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

/** Ingame-Menü: Anzeigen verschieben und schalten, dazu Soundboard, Spotify und Browser. */
public final class HudScreen extends Screen {
	private static final int PANEL_W = 252;
	private static final int PANEL_H = 176;

	private final Screen parent;
	private HudElementType dragged;
	private double gripX;
	private double gripY;
	private volatile String message = "";
	private boolean wasConnected;

	public HudScreen(Screen parent) {
		super(Component.literal("Nachtfalk"));
		this.parent = parent;
	}

	private int left() {
		return (width - PANEL_W) / 2;
	}

	private int top() {
		return (height - PANEL_H) / 2;
	}

	@Override
	protected void init() {
		HudConfig config = NachtfalkClient.config();
		int x = left() + 10;
		int y = top() + 26;
		int column = (PANEL_W - 24) / 2;
		int index = 0;
		for (HudElementType type : Hud.all()) {
			HudConfig.Element element = config.elements.get(type);
			button(x + index % 2 * (column + 4), y + index / 2 * 18, column, 16, type.label + (element.enabled ? ": an" : ": aus"), () -> {
				element.enabled = !element.enabled;
				rebuildWidgets();
			});
			index++;
		}
		y += 78;
		button(x, y, 20, 16, "-", () -> scale(-0.1f));
		button(x + column - 20, y, 20, 16, "+", () -> scale(0.1f));
		button(x + column + 4, y, column, 16, config.background ? "Hintergrund: an" : "Hintergrund: aus", () -> {
			config.background = !config.background;
			rebuildWidgets();
		});
		y += 22;
		LauncherBridge bridge = NachtfalkClient.bridge();
		boolean online = bridge.state().connected();
		wasConnected = online;
		button(x, y, column, 16, "Soundboard", () -> minecraft.gui.setScreen(new SoundScreen(this))).active = online;
		button(x + column + 4, y, column, 16, "Browser im Client", () -> bridge.openBrowser(this::report)).active = online;
		y += 18;
		boolean control = online && bridge.state().canControl();
		int third = (column - 4) / 3;
		button(x, y, third, 16, "|<", () -> bridge.spotify("previous", this::report)).active = control;
		button(x + third + 2, y, third, 16, "> ||", () -> {
			LauncherBridge.Track track = bridge.state().track();
			bridge.spotify(track != null && track.playing() ? "pause" : "play", this::report);
		}).active = control;
		button(x + (third + 2) * 2, y, third, 16, ">|", () -> bridge.spotify("next", this::report)).active = control;
		addRenderableWidget(new Theme.FlatButton(x + column + 4, y, column, 16, "Fertig", true, this::onClose));
	}

	private Theme.FlatButton button(int x, int y, int width, int height, String label, Runnable action) {
		return addRenderableWidget(new Theme.FlatButton(x, y, width, height, label, false, action));
	}

	private void report(String text) {
		message = text;
	}

	private void scale(float change) {
		HudConfig config = NachtfalkClient.config();
		config.scale = Math.round(Math.min(2.5f, Math.max(0.5f, config.scale + change)) * 10) / 10f;
	}

	@Override
	public void tick() {
		if (NachtfalkClient.bridge().state().connected() != wasConnected) rebuildWidgets();
	}

	@Override
	public void extractBackground(GuiGraphicsExtractor gui) {
		if (minecraft.level == null) Theme.landscape(gui);
		else gui.fill(0, 0, width, height, 0x60000000);
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor gui) {
		HudConfig config = NachtfalkClient.config();
		config.elements.forEach((type, element) -> {
			if (element.enabled) NachtfalkClient.hud().draw(gui, type, true);
		});
		gui.fill(left(), top(), left() + PANEL_W, top() + PANEL_H, Theme.PANEL);
		gui.fill(left(), top(), left() + PANEL_W, top() + 2, config.accent);
		gui.text(font, "Nachtfalk", left() + 10, top() + 10, Theme.TEXT, false);
		String hint = "Anzeigen mit der Maus ziehen";
		gui.text(font, hint, left() + PANEL_W - 10 - font.width(hint), top() + 10, Theme.MUTED, false);
		int column = (PANEL_W - 24) / 2;
		gui.centeredText(font, String.format(Locale.GERMAN, "Größe %d %%", Math.round(config.scale * 100)), left() + 10 + column / 2, top() + 108, Theme.TEXT);
		LauncherBridge.State state = NachtfalkClient.bridge().state();
		String status = !message.isEmpty() ? message
			: !state.connected() ? "Der Launcher ist geschlossen."
			: state.track() != null ? state.track().title() + " - " + state.track().artist() : "Mit dem Launcher verbunden";
		gui.text(font, font.plainSubstrByWidth(status, PANEL_W - 20), left() + 10, top() + PANEL_H - 12, Theme.MUTED, false);
		super.extractRenderState(gui);
	}

	@Override
	public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
		if (super.mouseClicked(event, doubleClick)) return true;
		if (!event.isLeftMouse() || inPanel(event.x(), event.y())) return false;
		HudConfig config = NachtfalkClient.config();
		for (HudElementType type : Hud.all().reversed()) {
			Hud.Bounds bounds = NachtfalkClient.hud().bounds(type, width, height, true);
			if (config.elements.get(type).enabled && bounds.contains(event.x(), event.y())) {
				dragged = type;
				gripX = event.x() - bounds.x();
				gripY = event.y() - bounds.y();
				return true;
			}
		}
		return false;
	}

	private boolean inPanel(double x, double y) {
		return x >= left() && y >= top() && x < left() + PANEL_W && y < top() + PANEL_H;
	}

	@Override
	public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
		if (dragged == null) return super.mouseDragged(event, dx, dy);
		Hud.Bounds bounds = NachtfalkClient.hud().bounds(dragged, width, height, true);
		HudConfig.Element element = NachtfalkClient.config().elements.get(dragged);
		element.x = (float) Math.max(0, Math.min(width - bounds.width(), event.x() - gripX)) / width;
		element.y = (float) Math.max(0, Math.min(height - bounds.height(), event.y() - gripY)) / height;
		return true;
	}

	@Override
	public boolean mouseReleased(MouseButtonEvent event) {
		dragged = null;
		return super.mouseReleased(event);
	}

	@Override
	public void onClose() {
		minecraft.gui.setScreen(parent);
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
