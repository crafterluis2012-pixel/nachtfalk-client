package de.nachtfalk.client;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.resources.Identifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class NachtfalkClient implements ClientModInitializer {
	public static final String ID = "nachtfalk";
	static final Logger LOGGER = LoggerFactory.getLogger("Nachtfalk");

	private static HudConfig config;
	private static Hud hud;
	private static final LauncherBridge BRIDGE = new LauncherBridge();
	private static boolean vanillaTitle;

	private static KeyMapping toolbarKey;
	private KeyMapping menuKey;
	private KeyMapping soundKey;

	public static HudConfig config() {
		return config;
	}

	public static Hud hud() {
		return hud;
	}

	public static LauncherBridge bridge() {
		return BRIDGE;
	}

	static boolean isToolbarKey(KeyEvent event) {
		return toolbarKey.matches(event);
	}

	/** Zeigt für diese Sitzung wieder den Titelbildschirm von Minecraft. */
	static void showVanillaTitle() {
		vanillaTitle = true;
		Minecraft.getInstance().gui.setScreen(new TitleScreen());
	}

	@Override
	public void onInitializeClient() {
		config = HudConfig.load();
		hud = new Hud();
		HudElementRegistry.attachElementBefore(VanillaHudElements.CHAT, Identifier.fromNamespaceAndPath(ID, "hud"), hud);

		KeyMapping.Category category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath(ID, "main"));
		menuKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.nachtfalk.menu", InputConstants.KEY_RSHIFT, category));
		soundKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.nachtfalk.sounds", InputConstants.KEY_G, category));

		// Minecraft zählt nach Tastenposition: Wo US-Tastaturen das Semikolon haben, liegt auf deutschen das Ö.
		toolbarKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.nachtfalk.toolbar", InputConstants.KEY_SEMICOLON, category));

		ClientTickEvents.END_CLIENT_TICK.register(this::tick);
		BRIDGE.start();
		LOGGER.info("Nachtfalk ist bereit.");
	}

	private void tick(Minecraft client) {
		Badges.tick(client);
		// Nur den echten Titelbildschirm ersetzen, keine abgeleiteten Bildschirme anderer Mods.
		if (config.customMenu && !vanillaTitle && client.gui.screen() != null && client.gui.screen().getClass() == TitleScreen.class) {
			client.gui.setScreen(new MainMenuScreen());
		}
		while (toolbarKey.consumeClick()) {
			if (client.gui.screen() == null) client.gui.setScreen(new ToolbarScreen());
		}
		while (menuKey.consumeClick()) {
			if (client.gui.screen() == null) client.gui.setScreen(new HudScreen(null));
		}
		while (soundKey.consumeClick()) {
			if (client.gui.screen() == null) client.gui.setScreen(new SoundScreen(null));
		}
	}
}
