package de.nachtfalk.client;

import java.util.function.BooleanSupplier;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.input.InputWithModifiers;
import net.minecraft.network.chat.Component;

/** Gemeinsames Aussehen der eigenen Bildschirme: Farben, Logo, Landschaft und Schaltflächen. */
final class Theme {
	static final int TEXT = 0xFFE9EFE9;
	static final int MUTED = 0xFFA3B3AB;
	static final int PANEL = 0xF0131D1A;
	private static final int BUTTON = 0xE61B2824;
	private static final int BUTTON_HOVER = 0xF02D4039;

	/** Dieselbe Pixelkarte wie in scripts/make-icons.mjs. */
	private static final String[] LOGO = {
		"................",
		"....mmmmmm......",
		"..mmddddddmm....",
		".mddddddddddm...",
		".mdddddddddddm..",
		"mdddddkkkkkddd..",
		"mddddddaaakaal..",
		"mddddddakaaaall.",
		"mdddwwdaaadwalll",
		"mddwwwwdddwwwlll",
		"mddwwwwdddwwwwll",
		".mdwwwwwddwww..l",
		".mddwwwwwdww....",
		"..mddwwwwwww....",
		"...mdddwwww.....",
		".....mmmm.......",
	};

	private Theme() {}

	static void logo(GuiGraphicsExtractor gui, int x, int y, int pixel) {
		for (int row = 0; row < LOGO.length; row++) {
			String line = LOGO[row];
			for (int col = 0; col < line.length();) {
				char c = line.charAt(col);
				int end = col + 1;
				while (end < line.length() && line.charAt(end) == c) end++;
				int color = switch (c) {
					case 'd' -> 0xFF3B544A;
					case 'm' -> 0xFF5D7F70;
					case 'l' -> 0xFFA9BDB4;
					case 'w' -> 0xFFE9EFE9;
					case 'a' -> 0xFFF2A93B;
					case 'k' -> 0xFF0A0F0D;
					default -> 0;
				};
				if (color != 0) gui.fill(x + col * pixel, y + row * pixel, x + end * pixel, y + (row + 1) * pixel, color);
				col = end;
			}
		}
	}

	static void landscape(GuiGraphicsExtractor gui) {
		int w = gui.guiWidth();
		int h = gui.guiHeight();
		int middle = h * 55 / 100;
		gui.fillGradient(0, 0, w, middle, 0xFF0D1412, 0xFF1F3A35);
		gui.fillGradient(0, middle, w, h, 0xFF1F3A35, 0xFF8A5A2C);
		for (int i = 0; i < 46; i++) {
			int x = (int) (i * 73.7 * 7 % w);
			int y = (int) (i * 37.3 % (h * 0.45));
			gui.fill(x, y, x + 1, y + 1, (0x50 + i * 17 % 10 * 14) << 24 | 0xFFFFFF);
		}
		int moon = Math.max(12, h / 11);
		gui.fill(w * 74 / 100, h / 8, w * 74 / 100 + moon, h / 8 + moon, 0xFFF2C77A);
		ridge(gui, w, h, 0.66f, 0.13f, 6, 1.3, 0xFF1C332E);
		ridge(gui, w, h, 0.77f, 0.1f, 8, 4.2, 0xFF142621);
		ridge(gui, w, h, 0.88f, 0.05f, 12, 2.1, 0xFF0B1311);
	}

	private static void ridge(GuiGraphicsExtractor gui, int w, int h, float base, float amplitude, int block, double seed, int color) {
		for (int x = 0; x < w; x += block) {
			double p = x * 320.0 / w;
			double n = Math.sin(p * 0.021 + seed) * 0.6 + Math.sin(p * 0.053 + seed * 2.3) * 0.3 + Math.sin(p * 0.13 + seed * 4.1) * 0.1;
			int y = (int) Math.round((base - n * amplitude) * h / block) * block;
			gui.fill(x, y, x + block, h, color);
		}
	}

	static class FlatButton extends AbstractButton {
		private final Runnable action;
		private final boolean primary;

		FlatButton(int x, int y, int width, int height, String label, boolean primary, Runnable action) {
			super(x, y, width, height, Component.literal(label));
			this.action = action;
			this.primary = primary;
		}

		@Override
		public void onPress(InputWithModifiers input) {
			action.run();
		}

		@Override
		protected void extractContents(GuiGraphicsExtractor gui) {
			int accent = NachtfalkClient.config().accent;
			boolean lit = isActive() && isHighlighted();
			gui.fill(getX(), getY(), getRight(), getBottom(), primary ? accent : lit ? BUTTON_HOVER : BUTTON);
			if (lit) gui.fill(getX(), getY(), getX() + 2, getBottom(), primary ? 0xFFFFFFFF : accent);
			var font = Minecraft.getInstance().font;
			String text = getMessage().getString();
			int space = getWidth() - 8;
			if (font.width(text) > space) text = font.plainSubstrByWidth(text, space - font.width("…")) + "…";
			int color = primary ? 0xFF0D1412 : isActive() ? TEXT : 0xFF6E7D76;
			gui.text(font, text, getX() + (getWidth() - font.width(text)) / 2, getY() + (getHeight() - 8) / 2, color, false);
		}

		@Override
		protected void updateWidgetNarration(NarrationElementOutput output) {
			defaultButtonNarrationText(output);
		}
	}

	/** Schalter mit kurzem Namen. Der Balken unten zeigt, ob er an ist; Vorleseprogramme hören den vollen Namen. */
	static final class ToggleButton extends FlatButton {
		private final String shown;
		private final String name;
		private final BooleanSupplier on;

		ToggleButton(int x, int y, int width, int height, String shown, String name, BooleanSupplier on, Runnable toggle) {
			super(x, y, width, height, "", false, toggle);
			this.shown = shown;
			this.name = name;
			this.on = on;
			describe();
		}

		private void describe() {
			setMessage(Component.literal(name + (on.getAsBoolean() ? ": an" : ": aus")));
		}

		@Override
		public void onPress(InputWithModifiers input) {
			super.onPress(input);
			describe();
		}

		@Override
		protected void extractContents(GuiGraphicsExtractor gui) {
			boolean enabled = on.getAsBoolean();
			gui.fill(getX(), getY(), getRight(), getBottom(), isHighlighted() ? BUTTON_HOVER : BUTTON);
			gui.fill(getX(), getBottom() - 2, getRight(), getBottom(), enabled ? NachtfalkClient.config().accent : 0xFF35453F);
			var font = Minecraft.getInstance().font;
			String text = font.plainSubstrByWidth(shown, getWidth() - 2);
			gui.text(font, text, getX() + (getWidth() - font.width(text)) / 2, getY() + 4, enabled ? TEXT : MUTED, false);
		}
	}
}
