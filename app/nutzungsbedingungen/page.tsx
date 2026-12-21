import type { Metadata } from "next";
import { GamesonContact, GamesonLegal } from "@/components/gameson-legal";

export const metadata: Metadata = {
  title: "Nutzungsbedingungen – Gameson",
  description: "Die Regeln für Gastspiele, dein Gameson-Profil, öffentliche Lobbys und die globale Catan-Rangliste.",
};

export default function Nutzungsbedingungen() {
  return <GamesonLegal title="Nutzungsbedingungen" intro="Auf Gameson könnt ihr ohne Konto spielen und die Catan-Rangliste ansehen. Um selbst in der Rangliste zu erscheinen, musst du dich anmelden und mindestens eine Onlinepartie gewinnen oder einen Gastsieg übernehmen.">
    <h2>Dein Zugang</h2>
    <p>Du kannst als Gast weiterspielen oder dich mit deinem eigenen Google- oder Steam-Konto anmelden.
      Für den Zugang zu deinem Gameson-Profil brauchst du bei der nächsten Anmeldung dasselbe Konto
      beim selben Anbieter. Für dessen Dienst gelten die jeweiligen Nutzungsbedingungen.</p>
    <p>Auf einem gemeinsam genutzten Gerät solltest du dich nach dem Spielen abmelden.
      Gespeicherte Lobbys können in diesem Browser weiterhin zugänglich sein.</p>

    <h2>Dein Name und dein Foto</h2>
    <p>Du kannst einen Spitznamen wählen und dein Profilfoto jederzeit ändern oder entfernen.
      Sobald deinem Profil ein Catan-Sieg zugeordnet ist, sind der aktuelle Profilname und das Foto
      in der globalen Rangliste öffentlich. Das gilt auch für das beim ersten Anmelden übernommene Anbieterfoto.</p>
    <p>Wähle nur Bilder und Namen, die du öffentlich verwenden darfst. Respektiere die Rechte anderer
      und gib dich nicht als eine andere Person aus. Veröffentliche keine privaten Daten anderer Personen.</p>

    <h2>Lobbys und Spielregeln</h2>
    <p>Teile den Lobbycode oder Einladungslink nur mit den Personen, die du einladen möchtest.
      Prüfe beim Erstellen die Sichtbarkeit. Auch bei einer ausgeblendeten Catan-Lobby können Personen
      mit dem Code oder Link einer laufenden Partie zuschauen.</p>
    <p>Für jede Partie gelten die Regeln und Einstellungen des jeweiligen Spiels.
      Wählt die Inhalte passend zu eurer Gruppe. Die mit 18+ gekennzeichneten Wortlisten in Imposter
      sind ausschließlich für volljährige Gruppen bestimmt.</p>

    <h2>So zählen Catan-Siege</h2>
    <ul>
      <li>Jede abgeschlossene Onlinepartie mit festgestelltem Sieg zählt einmal. Auch private Lobbys zählen.
        Lokale Partien, abgebrochene Spiele und das Zuschauen bringen keine Siege.</li>
      <li>Dein Platz wird beim Erstellen oder Betreten der Lobby einem Konto oder einer Gastkennung zugeordnet.
        Du kannst deinen Rundennamen vor dem Start ändern. Ein Kontowechsel wirkt sich erst beim nächsten Lobbybeitritt aus.</li>
      <li>Nach der Anmeldung kannst du alle offenen Gastsiege aus diesem Browser zusammen übernehmen.
        Bestätige das nur, wenn alle Siege dir gehören. Wenn sich mehrere Personen den Browser teilen,
        kannst du die Übernahme überspringen.</li>
      <li>Die Rangliste richtet sich allein nach der Zahl der Siege. Bei gleicher Siegzahl teilt ihr euch den Rang.</li>
    </ul>

    <h2>Fair spielen</h2>
    <p>Spielt respektvoll miteinander. Manipuliert keine Spielstände oder Ranglisteneinträge und
      nutzt keine fremden Konten oder Lobbyzugänge. Wenn dir ein falsches Ergebnis oder ein
      problematischer Profilinhalt auffällt, kannst du ihn dem Betreiber melden.</p>

    <h2>Kontakt und Kontolöschung</h2>
    <p>Gameson wird von Iason Laskaridis betrieben. Bei Fragen, Meldungen oder einem Löschwunsch
      erreichst du ihn unter <GamesonContact />. Wie du die Löschung veranlasst und welche Daten
      Gameson speichert, steht in den <a href="/datenschutz#loeschung">Datenschutzhinweisen</a>.</p>
  </GamesonLegal>;
}
