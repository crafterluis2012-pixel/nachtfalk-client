package de.nachtfalk.client;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import net.fabricmc.loader.api.FabricLoader;

/** HUD-Einstellungen. Launcher und Mod teilen sich dieselbe Datei: config/nachtfalk.json. */
public final class HudConfig {
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
	private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("nachtfalk.json");

	public static final class Element {
		public boolean enabled;
		public float x;
		public float y;

		Element(boolean enabled, float x, float y) {
			this.enabled = enabled;
			this.x = x;
			this.y = y;
		}
	}

	/** Dateiformat, wie es auch der Launcher schreibt. */
	private static final class Data {
		Float scale;
		Boolean background;
		Boolean textShadow;
		String accent;
		Boolean customMenu;
		Boolean editedInGame;
		Map<String, Element> elements;
	}

	public float scale = 1;
	public boolean background = true;
	public boolean textShadow = true;
	public int accent = 0xFFF2A93B;
	public boolean customMenu = true;
	public final Map<HudElementType, Element> elements = new EnumMap<>(HudElementType.class);

	private HudConfig() {
		for (HudElementType type : HudElementType.values()) {
			elements.put(type, new Element(type.enabledByDefault, type.defaultX, type.defaultY));
		}
	}

	public static HudConfig load() {
		HudConfig config = new HudConfig();
		if (!Files.exists(FILE)) return config;
		try {
			Data data = GSON.fromJson(Files.readString(FILE), Data.class);
			if (data == null) return config;
			if (data.scale != null) config.scale = clamp(data.scale, 0.5f, 2.5f);
			if (data.background != null) config.background = data.background;
			if (data.textShadow != null) config.textShadow = data.textShadow;
			if (data.customMenu != null) config.customMenu = data.customMenu;
			if (data.accent != null && data.accent.matches("#[0-9a-fA-F]{6}")) {
				config.accent = 0xFF000000 | Integer.parseInt(data.accent.substring(1), 16);
			}
			if (data.elements != null) {
				for (HudElementType type : HudElementType.values()) {
					Element saved = data.elements.get(type.id());
					if (saved != null) config.elements.put(type, new Element(saved.enabled, clamp(saved.x, 0, 1), clamp(saved.y, 0, 1)));
				}
			}
		} catch (IOException | RuntimeException e) {
			NachtfalkClient.LOGGER.warn("HUD-Einstellungen sind nicht lesbar, es gelten die Vorgaben.", e);
		}
		return config;
	}

	/** Speichert und markiert die Datei, damit der Launcher die Änderung übernimmt. */
	public void save() {
		Data data = new Data();
		data.scale = scale;
		data.background = background;
		data.textShadow = textShadow;
		data.accent = String.format(Locale.ROOT, "#%06x", accent & 0xFFFFFF);
		data.customMenu = customMenu;
		data.editedInGame = true;
		data.elements = new LinkedHashMap<>();
		elements.forEach((type, element) -> data.elements.put(type.id(), element));
		try {
			Files.createDirectories(FILE.getParent());
			Path temp = FILE.resolveSibling("nachtfalk.json.tmp");
			Files.writeString(temp, GSON.toJson(data));
			Files.move(temp, FILE, StandardCopyOption.REPLACE_EXISTING);
		} catch (IOException e) {
			NachtfalkClient.LOGGER.error("HUD-Einstellungen konnten nicht gespeichert werden.", e);
		}
	}

	private static float clamp(float value, float min, float max) {
		return Float.isNaN(value) ? min : Math.min(max, Math.max(min, value));
	}
}
