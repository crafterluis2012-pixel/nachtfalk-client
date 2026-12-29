package de.nachtfalk.client;

import net.minecraft.SharedConstants;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.gui.screens.options.OptionsScreen;
import net.minecraft.client.gui.screens.worldselection.SelectWorldScreen;
import net.minecraft.network.chat.Component;

/** Eigenes Hauptmenü anstelle des Minecraft-Titelbildschirms. */
public final class MainMenuScreen extends Screen {
	public MainMenuScreen() {
		super(Component.literal("Nachtfalk"));
	}

	@Override
	protected void init() {
		int w = Math.min(180, width / 2 - 20);
		int x = Math.max(16, width / 12);
		int y = Math.max(72, height * 36 / 100);
		addRenderableWidget(new Theme.FlatButton(x, y, w, 24, "Einzelspieler", true, () -> minecraft.gui.setScreen(new SelectWorldScreen(this))));
		addRenderableWidget(new Theme.FlatButton(x, y + 28, w, 20, "Mehrspieler", false, () -> minecraft.gui.setScreen(new JoinMultiplayerScreen(this))));
		addRenderableWidget(new Theme.FlatButton(x, y + 52, w, 20, "Nachtfalk-Menü", false, () -> minecraft.gui.setScreen(new HudScreen(this))));
		int half = (w - 4) / 2;
		addRenderableWidget(new Theme.FlatButton(x, y + 76, half, 20, "Optionen", false, () -> minecraft.gui.setScreen(new OptionsScreen(this, minecraft.options))));
		addRenderableWidget(new Theme.FlatButton(x + w - half, y + 76, half, 20, "Beenden", false, minecraft::stop));
		// Realms, Barrierefreiheit und Mod-Listen bleiben über das Originalmenü erreichbar.
		addRenderableWidget(new Theme.FlatButton(x, y + 100, w, 16, "Minecraft-Originalmenü", false, NachtfalkClient::showVanillaTitle));
	}

	@Override
	public void extractBackground(GuiGraphicsExtractor gui) {
		Theme.landscape(gui);
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor gui) {
		super.extractRenderState(gui);
		int x = Math.max(16, width / 12);
		int y = Math.max(72, height * 36 / 100) - 46;
		Theme.logo(gui, x, y, 2);
		gui.pose().pushMatrix();
		gui.pose().translate(x + 42, y + 6);
		gui.pose().scale(3, 3);
		gui.text(font, "Nachtfalk", 0, 0, Theme.TEXT, false);
		gui.pose().popMatrix();
		gui.text(font, "Minecraft " + SharedConstants.getCurrentVersion().name(), 6, height - 12, Theme.MUTED, false);
		String notice = "Copyright Mojang AB";
		gui.text(font, notice, width - font.width(notice) - 6, height - 12, Theme.MUTED, false);
	}

	@Override
	public boolean shouldCloseOnEsc() {
		return false;
	}

	@Override
	public boolean isPauseScreen() {
		return false;
	}
}
