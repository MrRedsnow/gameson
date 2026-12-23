import type { Metadata } from "next";
import { GamesonContact, GamesonLegal } from "@/components/gameson-legal";

export const metadata: Metadata = {
  title: "Nutzungsbedingungen – Gameson",
  description: "Die Regeln für Gastspiele, dein Gameson-Profil, öffentliche Lobbys und die globale Catan-Rangliste.",
};

export default function Nutzungsbedingungen() {
  return <GamesonLegal title="Nutzungsbedingungen" intro="Du kannst ohne Konto spielen und die Catan-Rangliste ansehen. Du erscheinst dort erst, wenn du dein Profil freigibst und deinem Konto mindestens ein Sieg zugeordnet ist.">
    <h2>Dein Zugang</h2>
    <p>Du kannst als Gast spielen oder dich je nach Verfügbarkeit mit deinem eigenen Konto bei Google, Steam oder Apple anmelden.
      Für den Zugang zu deinem Gameson-Profil brauchst du bei der nächsten Anmeldung dasselbe Konto
      beim selben Anbieter. Für dessen Dienst gelten die jeweiligen Nutzungsbedingungen.</p>
    <p>Auf einem gemeinsam genutzten Gerät solltest du dich nach dem Spielen abmelden.
      Gespeicherte Lobbys können in diesem Browser weiterhin zugänglich sein.</p>

    <h2>Dein Name und dein Foto</h2>
    <p>Du kannst einen Spitznamen wählen und bei der ersten Anmeldung ein verfügbares Foto von Google oder
      Steam übernehmen. Du kannst dein Foto jederzeit ändern oder entfernen.</p>
    <p>Dein Profil ist zunächst privat. Mit der Freigabe für die Rangliste werden dein Profilname,
      deine Gameson-Profil-ID, dein Rang und die Zahl aller Siege weltweit sichtbar. Dein Foto gibst du
      für jedes Bild einzeln frei. Du kannst beide Freigaben jederzeit im Profil zurücknehmen und speichern.</p>
    <p>Wähle nur Bilder und Namen, die du öffentlich verwenden darfst. Respektiere die Rechte anderer
      und gib dich nicht als eine andere Person aus. Veröffentliche keine privaten Daten anderer Personen.</p>

    <h2>Lobbys und Spielregeln</h2>
    <p>Teile den Lobbycode oder Einladungslink nur mit den Personen, die du einladen möchtest.
      Wartende Online-Lobbys sind standardmäßig weltweit sichtbar. Die Spielleitung kann sie aus der Suche ausblenden.</p>
    <p>Das Zuschauen ist bei Catan zunächst ausgeschaltet. Stimmt euch ab, bevor die Spielleitung
      „Zuschauen erlauben“ aktiviert. In sichtbaren Lobbys können dann alle zuschauen, in ausgeblendeten
      Lobbys Personen mit dem Code oder Link. Sie sehen eure Rundennamen und öffentlichen Spielzüge.
      Die Spielleitung kann die Freigabe jederzeit zurücknehmen. Für eine neue Partie ist sie wieder aus.</p>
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
        Das geht bis zu 365 Tage nach dem jeweiligen Sieg, solange das Gastcookie verfügbar ist.
        Bestätige das nur, wenn alle Siege dir gehören. Wenn sich mehrere Personen den Browser teilen,
        kannst du die Übernahme überspringen.</li>
      <li>Nur freigegebene Profile zählen für die Rangliste. Bei gleicher Siegzahl teilt ihr euch den Rang.</li>
    </ul>

    <h2>Fair spielen</h2>
    <p>Spielt respektvoll miteinander. Manipuliert keine Spielstände oder Ranglisteneinträge und
      nutzt keine fremden Konten oder Lobbyzugänge. Wenn dir ein falsches Ergebnis oder ein
      problematischer Profilinhalt auffällt, kannst du ihn dem Betreiber melden.</p>

    <h2>Kontakt und Kontolöschung</h2>
    <p>Im Profil kannst du deine Daten herunterladen und dein Konto einschließlich aller zugeordneten Siege
      endgültig löschen. Deine bisherigen Plätze bleiben ohne Kontobezug erhalten und bringen dir keine weiteren
      Kontosiege. Deine Rundennamen können bis zur Löschung der Lobby sichtbar bleiben.</p>
    <p>Gameson wird von Iason Laskaridis betrieben. Bei Fragen, Meldungen oder einem Löschwunsch
      erreichst du ihn unter <GamesonContact />. Einzelheiten findest du in den
      {" "}<a href="/datenschutz#loeschung">Datenschutzhinweisen</a>.</p>
  </GamesonLegal>;
}
