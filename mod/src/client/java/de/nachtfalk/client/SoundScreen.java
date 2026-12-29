package de.nachtfalk.client;

import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

/** Soundboard im Spiel. Die Sounds spielt der Launcher ab. */
public final class SoundScreen extends Screen {
	private final Screen parent;
	private int page;
	private List<LauncherBridge.Sound> shown = List.of();
	private volatile String message = "";

	public SoundScreen(Screen parent) {
		super(Component.literal("Soundboard"));
		this.parent = parent;
	}

	@Override
	protected void init() {
		shown = NachtfalkClient.bridge().state().sounds();
		int columns = Math.max(2, Math.min(5, (width - 40) / 104));
		int rows = Math.max(1, (height - 96) / 28);
		int size = columns * rows;
		int pages = Math.max(1, (shown.size() + size - 1) / size);
		page = Math.min(page, pages - 1);
		int startX = (width - (columns * 104 - 4)) / 2;
		for (int i = 0; i < size && page * size + i < shown.size(); i++) {
			LauncherBridge.Sound sound = shown.get(page * size + i);
			addRenderableWidget(new Theme.FlatButton(startX + i % columns * 104, 44 + i / columns * 28, 100, 24, sound.name(), false,
				() -> NachtfalkClient.bridge().playSound(sound.id(), this::report)));
		}
		int y = height - 30;
		int x = width / 2 - 152;
		addRenderableWidget(new Theme.FlatButton(x, y, 60, 20, "<", false, () -> turn(-1))).active = page > 0;
		addRenderableWidget(new Theme.FlatButton(x + 64, y, 60, 20, ">", false, () -> turn(1))).active = page < pages - 1;
		addRenderableWidget(new Theme.FlatButton(x + 128, y, 86, 20, "Alles stoppen", false, () -> NachtfalkClient.bridge().stopSounds(this::report)));
		addRenderableWidget(new Theme.FlatButton(x + 218, y, 86, 20, "Fertig", true, this::onClose));
	}

	private void turn(int by) {
		page += by;
		rebuildWidgets();
	}

	private void report(String text) {
		message = text;
	}

	@Override
	public void tick() {
		if (!shown.equals(NachtfalkClient.bridge().state().sounds())) rebuildWidgets();
	}

	@Override
	public void extractBackground(GuiGraphicsExtractor gui) {
		if (minecraft.level == null) Theme.landscape(gui);
		gui.fill(0, 0, width, height, 0xB00A100E);
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor gui) {
		super.extractRenderState(gui);
		gui.centeredText(font, "Soundboard", width / 2, 14, Theme.TEXT);
		String status = !message.isEmpty() ? message
			: !NachtfalkClient.bridge().state().connected() ? "Der Launcher ist geschlossen."
			: shown.isEmpty() ? "Füge im Launcher Sounds hinzu, dann erscheinen sie hier." : "";
		gui.centeredText(font, status, width / 2, 28, Theme.MUTED);
	}

	@Override
	public void onClose() {
		minecraft.gui.setScreen(parent);
	}

	@Override
	public boolean isPauseScreen() {
		return false;
	}
}
