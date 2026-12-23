import type { Metadata } from "next";
import { GamesonContact, GamesonLegal } from "@/components/gameson-legal";

export const metadata: Metadata = {
  title: "Datenschutz – Gameson",
  description: "Wie Gameson Spielstände, Anmeldedaten, Profilfotos und Catan-Siege verarbeitet und wie du deine Rechte ausübst.",
};

export default function Datenschutz() {
  return <GamesonLegal title="Datenschutz" intro={<>
    Du kannst ohne Konto spielen. Du entscheidest, ob du in der Catan-Rangliste erscheinst.
    Dein Foto kannst du für das Spiel und die Rangliste getrennt freigeben. <a href="#loeschung">So lädst du deine Daten herunter oder löschst dein Konto.</a>
  </>}>
    <h2>Wer ist verantwortlich?</h2>
    <p>Iason Laskaridis betreibt Gameson und ist für die Verarbeitung deiner Daten verantwortlich.
      Du erreichst ihn unter <GamesonContact />.</p>

    <h2>Spielen und Zuschauen</h2>
    <p>Bei jedem Seitenaufruf verarbeitet der Server deine IP-Adresse und die angefragte Adresse, um die Seite auszuliefern.
      Um zu viele Anfragen zu begrenzen, nutzt Gameson zeitlich wechselnde Prüfwerte aus deiner IP-Adresse.
      Die Lobbysuche ist unabhängig von deiner IP-Adresse und benötigt keinen GPS-Standort.
      Die Zugriffsprotokolle des Webservers Nginx sind für Gameson deaktiviert.</p>
    <p>Bei Onlinepartien speichert Gameson den Lobby- und Rundennamen, deinen Platz, eine Sitzungskennung
      und den Spielstand. Je nach Spiel gehören dazu etwa Rollen, Züge, Abstimmungen oder Antworten.
      Die Gruppe sieht die Angaben, die nach den jeweiligen Spielregeln sichtbar sind.</p>
    <p>Öffentliche Lobbys erscheinen vor dem Start weltweit in der Spielsuche. Dort sind der Lobbyname,
      der Lobbycode und die Spielerzahl sichtbar. Wer den Code oder Link kennt, kann die Lobby auch dann finden,
      wenn die Spielleitung sie aus der Suche ausblendet. Lokale Partien bleiben auf dem Gerät.</p>
    <p><strong>Zuschauen ist bei Catan zunächst ausgeschaltet.</strong> Die Spielleitung kann es für die aktuelle
      Partie erlauben und wieder ausschalten. Bei einer sichtbaren Lobby können dann weltweit auch Außenstehende
      zuschauen. Bei einer ausgeblendeten Lobby brauchen sie den passenden Code oder Link. Sie sehen eure
      Rundennamen und öffentlichen Spielzüge. Handkarten bleiben geheim. Du kannst einen eigenen Rundennamen wählen,
      auch wenn das Spiel deinen Profilnamen vorschlägt.</p>

    <h2>Anmeldung mit Google, Steam oder Apple</h2>
    <p>Wenn du einen Anbieter auswählst, öffnet sich dessen Anmeldeseite. Er erhält deine IP-Adresse
      und die Information, dass du dich bei Gameson anmelden möchtest. Dein Passwort gibst du dort ein.
      Gameson speichert weder dein Passwort noch deine E-Mail-Adresse im Profil.
      Welche Anbieter verfügbar sind, siehst du bei der Anmeldung.</p>
    <ul>
      <li><strong>Google</strong> bestätigt deine Kontokennung. Gameson fordert die Berechtigungen <code>openid</code> und
        {" "}<code>profile</code> an. Google kann dabei auch deinen Namen und die Adresse deines Profilfotos übermitteln.
        Aus diesen Profilangaben nutzt Gameson nur die Bildadresse für den optionalen Fotoimport.</li>
      <li><strong>Steam</strong> bestätigt deine Steam-ID über OpenID. Damit kann Gameson die Adresse deines
        öffentlichen Profilbilds für den Fotoimport ermitteln.</li>
      <li><strong>Apple</strong> bestätigt eine Kennung für dein Konto. Gameson fordert bei Apple weder deinen Namen
        noch deine E-Mail-Adresse an.</li>
    </ul>
    <p>Um dich wiederzuerkennen, speichert Gameson einen Prüfwert aus Anbieter und Kontokennung.
      Dein Gameson-Profil erhält eine eigene ID und zunächst einen automatisch erzeugten Namen.
      Die Anmeldekennung des Anbieters erscheint nicht in der Rangliste.</p>

    <h2>Dein Profilfoto</h2>
    <p>Wenn du dein Konto mit Google oder Steam erstellst, merkt sich Gameson eine verfügbare Bildadresse
      für den Import. Sie ist höchstens zehn Minuten nutzbar. Erst wenn du „Anbieterfoto übernehmen“ wählst,
      lädt der Server das Bild und zeigt dir eine Vorschau. Du kannst auch ein eigenes Foto auswählen.</p>
    <p>Beim Speichern überträgt dein Browser das Bild als verkleinertes JPEG mit 160 × 160 Pixeln.
      Du kannst es jederzeit ändern oder entfernen. Die Bildadresse wird beim Speichern oder Entfernen eines Fotos
      gelöscht, sonst nach Ablauf der Frist bei der nächsten Anmeldung oder der täglichen Bereinigung.
      Dein Profil beim Anbieter bleibt unverändert.</p>
    <p>Dein Foto bleibt zunächst privat. Wenn du „Profilfoto in Catan-Lobbys und Partien zeigen“ aktivierst
      und speicherst, sehen deine Mitspielenden das Foto neben deinem Rundennamen. Erlaubt die Spielleitung
      das Zuschauen, ist es auch für Zuschauer und in der Lobbyübersicht dieser Partie sichtbar.</p>
    <p>Die Freigabe für die Rangliste ist davon unabhängig. Du kannst beide Freigaben einzeln zurücknehmen,
      indem du das jeweilige Häkchen entfernst und „Profil speichern“ wählst. Wenn du dein Foto ersetzt,
      musst du für das neue Bild erneut auswählen, wo es sichtbar sein soll.</p>

    <h2>Catan-Siege und öffentliche Rangliste</h2>
    <p>Beim Erstellen oder Betreten einer Online-Lobby ordnet Gameson deinen Platz dem angemeldeten Konto
      oder einer Gastkennung zu. Für jeden Sieg speichert Gameson die Partiekennung, den Zeitpunkt und diese
      Zuordnung. Das gilt auch für private Lobbys. Dein Rundenname kann vom Profilnamen abweichen.</p>
    <p>Wenn du im Profil „Profil und Siege öffentlich zeigen“ aktivierst und speicherst, erscheinen ab dem ersten Sieg
      deine Gameson-Profil-ID, dein aktueller Profilname, der Rang und die Gesamtzahl deiner Siege in der Rangliste.
      Diese Angaben sind weltweit ohne Anmeldung abrufbar. Die Rangliste zeigt keine einzelnen Partien.
      Dein Foto erscheint in der Rangliste nur, wenn du auch „Dieses Foto ebenfalls veröffentlichen“ auswählst.</p>
    <p>Gameson speichert den Zeitpunkt der jeweiligen Freigabe. Du kannst die Häkchen jederzeit entfernen und
      „Profil speichern“ wählen. Dann verschwinden die entsprechenden Angaben aus der Rangliste.
      Deine Siege bleiben auf deinem Konto.</p>
    <p>Nach der Anmeldung kannst du alle offenen Siege der Gastkennung auf einmal übernehmen.
      <strong> Auf geteilten Geräten können Siege anderer Personen dabei sein.</strong> Wenn du überspringst,
      merkt sich Gameson den aktuellen Stand für dieses Konto und fragt bei neuen Gastsiegen erneut.</p>

    <h2>Cookies und Speicher auf deinem Gerät</h2>
    <ul>
      <li>Ein Cookie sichert den Anmeldevorgang für höchstens zehn Minuten ab.
        Das Sitzungscookie hält dich bis zur Abmeldung, längstens 90 Tage, angemeldet.</li>
      <li>Bei einer Catan-Onlinepartie als Gast speichert Gameson eine zufällige Kennung für bis zu 365 Tage
        in einem Cookie. Sie ermöglicht die spätere Übernahme deiner Siege.</li>
      <li>Der Browser merkt sich deine Einstiegsauswahl, Einstellungen und je nach Spiel Namen, Lobbyzugänge
        und lokale Spielstände. Für das Offline-Spielen speichert er außerdem Seiten und Spieldateien zwischen.</li>
    </ul>
    <p>Du kannst die Websitedaten im Browser löschen. Dann können gespeicherte Partien, Lobbyzugänge und
      der Zugriff auf Gastsiege verloren gehen. Daten auf dem Server bleiben davon unberührt.</p>
    <p>Für Speicherzugriffe, die für eine ausdrücklich gewünschte Funktion unbedingt erforderlich sind,
      gilt <a href="https://www.gesetze-im-internet.de/ttdsg/__25.html">§ 25 Abs. 2 Nr. 2 TDDDG</a>.
      Gameson setzt keine Werbe- oder Trackingdienste ein.</p>

    <h2>Wer erhält Daten?</h2>
    <p>Neben den genannten Mitspielenden, Zuschauern und Besuchern der Rangliste können technische
      Dienstleister für den Serverbetrieb Daten verarbeiten. Schreibst du an den Betreiber, verarbeitet
      auch der E-Mail-Dienst von Google deine Adresse und Nachricht.</p>
    <p>Google, Apple und Valve, der Betreiber von Steam, können Daten auch außerhalb des Europäischen Wirtschaftsraums
      verarbeiten, insbesondere in den USA. Die Anbieter informieren über ihre Verarbeitung und die jeweiligen Garantien,
      etwa das EU-US Data Privacy Framework oder Standardvertragsklauseln, in den
      {" "}<a href="https://policies.google.com/privacy?hl=de">Datenschutzhinweisen von Google</a>,
      den <a href="https://policies.google.com/privacy/frameworks?hl=de">Hinweisen zu Datenübermittlungen bei Google</a>,
      der <a href="https://www.apple.com/legal/privacy/de-ww/">Datenschutzrichtlinie von Apple</a>
      {" "}und der <a href="https://store.steampowered.com/privacy_agreement/?l=german">Datenschutzerklärung von Steam</a>.</p>

    <h2>Wie lange bleiben Daten gespeichert?</h2>
    <p>Gameson prüft täglich, welche Daten es löschen kann. Dazu gehören abgelaufene Anmeldevorgänge,
      Sitzungen, Bildadressen und Prüfwerte zur Begrenzung von Anfragen. Auch die Spiele selbst bereinigen Lobbys.
      Bei Catan, HIVE, CORE BALL und Stadt Land Fluss gilt eine Woche ohne Aktualisierung als Grenze.
      Bei Imposter und Werwolf sind es zwölf Stunden Inaktivität oder 30 Minuten nach dem Ergebnis.
      BAINTPALL prüft im Abstand von zwei Stunden, ob noch jemand verbunden ist, und entfernt leere Räume.</p>
    <p>Profil und zugeordnete Siege bleiben für die Dauer des Kontos gespeichert. Offene Gastsiege kannst du
      bis zu 365 Tage nach dem jeweiligen Sieg übernehmen, solange du noch Zugriff auf das Gastcookie hast.
      Danach schließt Gameson sie von der Übernahme aus und entfernt sie bei der nächsten Bereinigung.
      Dabei passt es auch die Vermerke zu übersprungenen Siegen an. Kontaktanfragen werden für die Bearbeitung
      des jeweiligen Anliegens aufbewahrt.</p>
    <p>Zum Schutz vor Datenverlust legt Gameson täglich und vor Updates verschlüsselte Sicherungskopien auf dem
      Server an. Bereits gelöschte Daten können in älteren Kopien enthalten sein. Nach einer erfolgreichen
      Sicherung entfernt Gameson Kopien, die älter als 14 Tage sind. Bei technischen Störungen können sich
      die Sicherung und die anschließende Bereinigung verzögern.</p>

    <h2>Rechtsgrundlagen</h2>
    <p>Für die Bereitstellung der von dir genutzten Spiel- und Kontofunktionen gilt Art. 6 Abs. 1 Buchst. b
      der <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=de">Datenschutz-Grundverordnung (DSGVO)</a>.
      Ohne die dafür nötigen Angaben kannst du die jeweilige Funktion nicht nutzen.</p>
    <p>Ein Profilfoto und die Veröffentlichung deiner Angaben in der Rangliste sind freiwillig.
      Grundlage ist deine Einwilligung nach Art. 6 Abs. 1 Buchst. a DSGVO. Du kannst sie jederzeit für die Zukunft
      widerrufen, indem du im Profil das Foto entfernst oder die jeweilige Freigabe zurücknimmst und speicherst.
      Die Rechtmäßigkeit der bisherigen Verarbeitung bleibt davon unberührt.</p>
    <p>Der Schutz vor Missbrauch und Datenverlust sowie die Beantwortung allgemeiner Anfragen beruhen auf berechtigten
      Interessen nach Art. 6 Abs. 1 Buchst. f DSGVO. Das gilt auch für die kurzzeitige Bereitstellung der Bildadresse,
      die die Einrichtung des Profils erleichtert, und für das Vormerken von Gastsiegen zur späteren Übernahme.
      Datenschutzanfragen bearbeitet der Betreiber zur Erfüllung seiner gesetzlichen Pflichten nach Art. 6 Abs. 1 Buchst. c DSGVO.</p>

    <h2 id="loeschung">Daten herunterladen, Konto löschen und Rechte ausüben</h2>
    <p>Öffne dein Profil und wähle „Daten herunterladen“. Die JSON-Datei enthält deine Profildaten und Freigaben,
      Sitzungsfristen, Angaben zu einem vorgemerkten Fotoimport, deine Siege, Angaben zu deinen Catan-Plätzen
      und übersprungenen Gastsiegen sowie offene Gastsiege dieses Browsers. Bewahre die Datei sicher auf.</p>
    <p>Über „Konto löschen“ entfernst du dein Profil einschließlich Foto, Freigaben, Kontokennung und
      zugeordneter Siege. Melde dich dafür bei Bedarf erneut mit demselben Konto an. Bestätige die Löschung
      innerhalb von zehn Minuten nach der Anmeldung mit „LÖSCHEN“ und „Endgültig löschen“.</p>
    <p>Alle Kontositzungen enden. Gameson trennt deine Plätze in Catan-Lobbys vom Konto.
      Rundennamen und Spielstände können bis zur Löschung der Lobby erhalten bleiben. Nicht übernommene
      Gastsiege, lokale Daten auf deinen Geräten und dein Konto beim Anmeldeanbieter bleiben unberührt.</p>
    <p>Für weitere Auskünfte, eine Löschung oder andere Anliegen schreibe an <GamesonContact />.
      Zur Kontozuordnung helfen Profilname und Anmeldeanbieter. Sende kein Passwort und keine Zugangscodes.
      Bei Rückfragen zur Zuordnung kann der Betreiber einen Nachweis verlangen, dass das Konto dir gehört.</p>
    <p>Du kannst Auskunft und Berichtigung verlangen. Unter den gesetzlichen Voraussetzungen hast du außerdem
      Anspruch auf Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit. Du kannst dich bei einer
      Datenschutzaufsichtsbehörde beschweren, etwa an deinem Wohnort.</p>
    <p><strong>Dein Widerspruchsrecht.</strong> Du kannst einer Verarbeitung aufgrund berechtigter Interessen
      aus Gründen deiner besonderen Situation jederzeit widersprechen. Schreibe dafür an <GamesonContact />.</p>
  </GamesonLegal>;
}
