package de.nachtfalk.test;

import com.mojang.blaze3d.platform.InputConstants;
import com.sun.net.httpserver.HttpServer;
import de.nachtfalk.client.Badges;
import de.nachtfalk.client.HudElementType;
import de.nachtfalk.client.HudScreen;
import de.nachtfalk.client.MainMenuScreen;
import de.nachtfalk.client.NachtfalkClient;
import de.nachtfalk.client.SoundScreen;
import de.nachtfalk.client.ToolbarScreen;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.CameraType;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.ChatScreen;

/** Startet das echte Spiel, bedient Menü, HUD und Soundboard und legt Bildschirmfotos ab. */
public final class NachtfalkGameTest implements FabricClientGameTest {
	private static final String STATE = """
		{"track":{"title":"Testlied","artist":"Testband","playing":true},"canControl":true,
		"sounds":[{"id":"gong","name":"Gong","category":"Spiel"},{"id":"sieg","name":"Sieg","category":"Spiel"}]}""";

	private static final UUID OTHER = UUID.fromString("00000001-0000-0002-0000-000300000004");

	private final List<String> calls = new CopyOnWriteArrayList<>();

	@Override
	public void runTest(ClientGameTestContext context) {
		HttpServer launcher = startLauncher();
		try {
			run(context);
		} finally {
			launcher.stop(0);
		}
	}

	private void run(ClientGameTestContext context) {
		context.waitForScreen(MainMenuScreen.class);
		context.waitTicks(10);
		context.takeScreenshot("hauptmenue");

		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.runOnClient(client -> NachtfalkClient.config().elements.values().forEach(element -> element.enabled = true));
			context.waitFor(client -> NachtfalkClient.bridge().state().connected());
			context.waitTicks(40);
			context.takeScreenshot("hud");

			context.getInput().pressKey(InputConstants.KEY_RSHIFT);
			context.waitForScreen(HudScreen.class);
			context.waitTicks(5);
			context.takeScreenshot("hud-editor");
			dragFps(context);
			context.getInput().pressKey(InputConstants.KEY_ESCAPE);
			context.waitFor(client -> client.gui.screen() == null);
			check(saved().contains("\"editedInGame\": true"), "HUD-Änderung wurde nicht gespeichert");

			context.getInput().pressKey(InputConstants.KEY_G);
			context.waitForScreen(SoundScreen.class);
			context.waitTicks(5);
			context.takeScreenshot("soundboard");
			click(context, "Gong");
			context.waitTicks(20);
			check(calls.contains("POST /sound/gong"), "Sound-Klick kam nicht beim Launcher an: " + calls);
			context.getInput().pressKey(InputConstants.KEY_ESCAPE);
			context.waitFor(client -> client.gui.screen() == null);
			toolbar(context);
			badge(context, world);
		}
	}

	/** Eine Spielfigur mit Namen steht für einen anderen Spieler, der den Code SMILEY nutzt. */
	private void badge(ClientGameTestContext context, TestSingleplayerContext world) {
		world.getServer().runCommand("summon minecraft:mannequin ~ ~ ~4 {UUID:[I;1,2,3,4],CustomName:\"Mitspieler\",CustomNameVisible:1b,Rotation:[180f,0f]}");
		world.getServer().runCommand("tp @p ~ ~ ~ 0 0");
		context.waitFor(client -> "SMILEY".equals(Badges.codeOf(OTHER)), 300);
		check(calls.contains("POST /badges"), "Die Mod hat nicht nach Symbolen gefragt");
		context.waitTicks(20);
		context.takeScreenshot("smiley-mitspieler");
		world.getServer().runCommand("kill @e[type=minecraft:mannequin]");
		context.runOnClient(client -> client.options.setCameraType(CameraType.THIRD_PERSON_FRONT));
		context.waitTicks(20);
		context.takeScreenshot("smiley-selbst");
		context.runOnClient(client -> client.options.setCameraType(CameraType.FIRST_PERSON));
	}

	/** Die Taste liegt auf deutschen Tastaturen auf dem Ö. */
	private void toolbar(ClientGameTestContext context) {
		context.getInput().pressKey(InputConstants.KEY_SEMICOLON);
		context.waitForScreen(ToolbarScreen.class);
		context.waitTicks(5);
		context.takeScreenshot("leiste");
		click(context, "FPS: an");
		context.waitTicks(2);
		check(!enabled(context, HudElementType.FPS), "FPS-Schalter wirkt nicht");
		click(context, "Tasten: an");
		context.waitTicks(2);
		check(!enabled(context, HudElementType.KEYSTROKES), "Tasten-Schalter wirkt nicht");
		click(context, "FPS: aus");
		context.waitTicks(2);
		check(enabled(context, HudElementType.FPS), "FPS lässt sich nicht wieder einschalten");
		click(context, "Browser");
		context.waitTicks(20);
		check(calls.contains("POST /browser"), "Browser-Klick kam nicht beim Launcher an: " + calls);
		context.getInput().pressKey(InputConstants.KEY_SEMICOLON);
		context.waitFor(client -> client.gui.screen() == null);
		check(saved().contains("\"keystrokes\": {\n      \"enabled\": false"), "Schalter wurde nicht gespeichert: " + saved());

		// Beim Schreiben im Chat darf die Taste nichts öffnen, auch nicht nachträglich.
		context.getInput().pressKey(InputConstants.KEY_T);
		context.waitForScreen(ChatScreen.class);
		context.getInput().pressKey(InputConstants.KEY_SEMICOLON);
		context.waitTicks(5);
		check(context.computeOnClient(client -> client.gui.screen() instanceof ChatScreen), "Die Leiste hat den Chat verdrängt");
		context.getInput().pressKey(InputConstants.KEY_ESCAPE);
		context.waitTicks(5);
		check(context.computeOnClient(client -> client.gui.screen() == null), "Nach dem Chat ist ein Bildschirm offen");
	}

	private static boolean enabled(ClientGameTestContext context, HudElementType type) {
		return context.computeOnClient(client -> NachtfalkClient.config().elements.get(type).enabled);
	}

	private static void click(ClientGameTestContext context, String label) {
		double[] button = context.computeOnClient(client -> client.gui.screen().children().stream()
			.filter(child -> child instanceof AbstractWidget widget && widget.getMessage().getString().equals(label))
			.map(child -> (AbstractWidget) child).findFirst()
			.map(widget -> new double[] {widget.getX() + 10, widget.getY() + 8})
			.orElseThrow(() -> new AssertionError("Schaltfläche fehlt: " + label)));
		double scale = scale(context);
		context.getInput().setCursorPos(button[0] * scale, button[1] * scale);
		context.getInput().pressMouse(InputConstants.MOUSE_BUTTON_LEFT);
	}

	private void dragFps(ClientGameTestContext context) {
		float before = context.computeOnClient(client -> NachtfalkClient.config().elements.get(HudElementType.FPS).x);
		// Das Fenster rechnet in Bildpunkten, das Menü in GUI-Einheiten.
		double scale = scale(context);
		double[] grip = context.computeOnClient(client -> {
			var bounds = NachtfalkClient.hud().bounds(HudElementType.FPS, client.gui.screen().width, client.gui.screen().height, true);
			return new double[] {bounds.x() + 4, bounds.y() + 4};
		});
		context.getInput().setCursorPos(grip[0] * scale, grip[1] * scale);
		context.getInput().holdMouse(InputConstants.MOUSE_BUTTON_LEFT);
		context.waitTick();
		context.getInput().moveCursor(60 * scale, 0);
		context.waitTick();
		context.getInput().releaseMouse(InputConstants.MOUSE_BUTTON_LEFT);
		context.waitTick();
		float after = context.computeOnClient(client -> NachtfalkClient.config().elements.get(HudElementType.FPS).x);
		check(after > before + 0.05f, "FPS-Anzeige wurde nicht verschoben: " + before + " -> " + after);
	}

	private static double scale(ClientGameTestContext context) {
		return context.computeOnClient(client -> (double) client.getWindow().getGuiScale());
	}

	private static void check(boolean ok, String message) {
		if (!ok) throw new AssertionError(message);
	}

	private static String saved() {
		try {
			return Files.readString(FabricLoader.getInstance().getConfigDir().resolve("nachtfalk.json"));
		} catch (IOException e) {
			throw new AssertionError(e);
		}
	}

	/** Spielt den Launcher nach, damit der Test ohne die Desktop-App auskommt. */
	private HttpServer startLauncher() {
		try {
			HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
			server.createContext("/", exchange -> {
				boolean allowed = "Bearer test".equals(exchange.getRequestHeaders().getFirst("Authorization"));
				String route = exchange.getRequestMethod() + " " + exchange.getRequestURI();
				if (allowed) calls.add(route);
				String request = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
				String answer = "{\"ok\":true}";
				if (route.equals("GET /state")) answer = STATE;
				if (route.equals("POST /badges")) {
					String self = request.replaceAll(".*\"self\":\"([0-9a-f-]{36})\".*", "$1");
					answer = "{\"badges\":{\"" + self + "\":\"SMILEY\",\"" + OTHER + "\":\"SMILEY\"}}";
				}
				byte[] body = answer.getBytes(StandardCharsets.UTF_8);
				exchange.sendResponseHeaders(allowed ? 200 : 403, body.length);
				exchange.getResponseBody().write(body);
				exchange.close();
			});
			server.start();
			Path file = FabricLoader.getInstance().getConfigDir().resolve("nachtfalk-bridge.json");
			Files.createDirectories(file.getParent());
			Files.writeString(file, "{\"port\":" + server.getAddress().getPort() + ",\"token\":\"test\"}");
			return server;
		} catch (IOException e) {
			throw new AssertionError(e);
		}
	}
}
