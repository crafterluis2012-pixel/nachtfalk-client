package de.nachtfalk.client;

import java.util.Locale;

/** Alle Anzeigen mit ihren Vorgaben. Die Namen entsprechen den Schlüsseln in der gemeinsamen Datei. */
public enum HudElementType {
	FPS("FPS", true, 0.01f, 0.02f),
	PING("Ping", true, 0.01f, 0.07f),
	COORDS("Koordinaten", true, 0.01f, 0.12f),
	CLOCK("Uhrzeit", false, 0.92f, 0.07f),
	CPS("Klicks/Sek.", false, 0.01f, 0.17f),
	KEYSTROKES("Tasten", false, 0.01f, 0.72f),
	SERVER("Server", false, 0.01f, 0.22f),
	SPOTIFY("Spotify", true, 0.78f, 0.02f);

	public final String label;
	final boolean enabledByDefault;
	final float defaultX;
	final float defaultY;

	HudElementType(String label, boolean enabledByDefault, float defaultX, float defaultY) {
		this.label = label;
		this.enabledByDefault = enabledByDefault;
		this.defaultX = defaultX;
		this.defaultY = defaultY;
	}

	public String id() {
		return name().toLowerCase(Locale.ROOT);
	}
}
