package de.nachtfalk.client;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import net.fabricmc.loader.api.FabricLoader;

/**
 * Verbindung zum Launcher auf demselben Rechner. Adresse und Schlüssel stehen in config/nachtfalk-bridge.json.
 * Alles läuft in einem eigenen Thread, damit das Spiel nie auf das Netzwerk wartet.
 */
public final class LauncherBridge {
	public record Track(String title, String artist, boolean playing) {}

	public record Sound(String id, String name, String category) {}

	public record State(boolean connected, Track track, boolean canControl, List<Sound> sounds) {
		static final State OFFLINE = new State(false, null, false, List.of());
	}

	private record Response(Track track, boolean canControl, List<Sound> sounds) {}

	private record BadgeRequest(UUID self, Collection<UUID> players) {}

	private record BadgeResponse(Map<String, String> badges) {}

	private record Endpoint(int port, String token) {}

	private static final Gson GSON = new Gson();
	private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("nachtfalk-bridge.json");

	private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
	private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(task -> {
		Thread thread = new Thread(task, "Nachtfalk-Launcher");
		thread.setDaemon(true);
		return thread;
	});
	private volatile State state = State.OFFLINE;

	void start() {
		worker.scheduleWithFixedDelay(this::refresh, 0, 2, TimeUnit.SECONDS);
	}

	public State state() {
		return state;
	}

	public void playSound(String id, Consumer<String> onError) {
		post("/sound/" + id, onError);
	}

	public void stopSounds(Consumer<String> onError) {
		post("/sound/stop", onError);
	}

	public void spotify(String action, Consumer<String> onError) {
		post("/spotify/" + action, onError);
	}

	public void openBrowser(Consumer<String> onError) {
		post("/browser", onError);
	}

	/** Fragt, welche Spieler einen Creator-Code nutzen. Ohne Launcher gibt es keine Symbole. */
	void badges(UUID self, Collection<UUID> players, Consumer<Map<UUID, String>> onResult) {
		worker.execute(() -> {
			Map<UUID, String> found = new HashMap<>();
			try {
				HttpResponse<String> response = send("POST", "/badges", GSON.toJson(new BadgeRequest(self, players)));
				BadgeResponse data = response.statusCode() == 200 ? GSON.fromJson(response.body(), BadgeResponse.class) : null;
				if (data != null && data.badges() != null) data.badges().forEach((id, code) -> found.put(UUID.fromString(id), code));
			} catch (IOException | RuntimeException e) {
				// Launcher geschlossen oder Antwort unlesbar: dann eben ohne Symbole.
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
			}
			onResult.accept(Map.copyOf(found));
		});
	}

	private void refresh() {
		try {
			HttpResponse<String> response = send("GET", "/state");
			Response data = response.statusCode() == 200 ? GSON.fromJson(response.body(), Response.class) : null;
			state = data == null ? State.OFFLINE : new State(true, data.track(), data.canControl(), data.sounds() == null ? List.of() : List.copyOf(data.sounds()));
		} catch (IOException | RuntimeException e) {
			// Der Launcher ist geschlossen. Das ist normal; es wird weiter regelmäßig nachgesehen.
			state = State.OFFLINE;
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
	}

	private void post(String path, Consumer<String> onError) {
		worker.execute(() -> {
			try {
				HttpResponse<String> response = send("POST", path);
				if (response.statusCode() != 200) {
					JsonObject body = GSON.fromJson(response.body(), JsonObject.class);
					onError.accept(body != null && body.has("error") ? body.get("error").getAsString() : "Der Launcher meldet einen Fehler.");
				}
				refresh();
			} catch (IOException | RuntimeException e) {
				onError.accept("Der Nachtfalk-Launcher ist nicht erreichbar.");
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
			}
		});
	}

	private HttpResponse<String> send(String method, String path) throws IOException, InterruptedException {
		return send(method, path, null);
	}

	private HttpResponse<String> send(String method, String path, String body) throws IOException, InterruptedException {
		// Jedes Mal neu lesen: Nach einem Neustart des Launchers gelten andere Werte.
		Endpoint endpoint = GSON.fromJson(Files.readString(FILE), Endpoint.class);
		if (endpoint == null || endpoint.token() == null) throw new IOException("Keine Verbindungsdaten");
		HttpRequest request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + endpoint.port() + path))
			.timeout(Duration.ofSeconds(8))
			.header("Authorization", "Bearer " + endpoint.token())
			.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body))
			.build();
		return http.send(request, HttpResponse.BodyHandlers.ofString());
	}
}
