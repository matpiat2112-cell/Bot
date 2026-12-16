# Discord Staff Time System

Bot Discord do ewidencji czasu pracy moderatorów, supportów i administratorów.

## Funkcje
- Przyciski `START SHIFT` i `END SHIFT`.
- Weryfikacja przez prywatną wiadomość co 25 minut.
- 5 minut na potwierdzenie.
- Brak potwierdzenia kończy zmianę i zeruje tygodniowy wynik danej osoby.
- Tygodniowy ranking `/czas-pracy`.
- Archiwizacja wyników w poniedziałek o 00:00 czasu `Europe/Warsaw`.
- Historia zmian i zdarzeń pozostaje w bazie SQLite.

## Wymagania
- Node.js 18.18 lub nowszy.
- Aplikacja-bot utworzona w Discord Developer Portal.
- Bot zaproszony na serwer z uprawnieniami: View Channels, Send Messages, Embed Links, Read Message History oraz Send Messages in Threads (jeśli używasz wątku).
- Włączony Server Members Intent w ustawieniach bota, jeśli używasz identyfikatorów ról.

## Instalacja
1. Rozpakuj projekt.
2. Zmień nazwę `.env.example` na `.env`.
3. Uzupełnij `DISCORD_TOKEN`, `CLIENT_ID` i `GUILD_ID`.
4. Wpisz ID ról w `ROLE_ADMIN`, `ROLE_MODERATOR` i `ROLE_SUPPORT`.
5. Otwórz terminal w folderze projektu i wykonaj:

   ```bash
   npm install
   npm start
   ```

6. Na serwerze Discord użyj `/setup-panel`, aby opublikować panel.
7. Użyj `/czas-pracy`, aby wyświetlić ranking tygodnia.

## Konfiguracja ról
Włącz tryb deweloperski Discorda, kliknij prawym przyciskiem rolę i wybierz „Kopiuj identyfikator”. Wklej identyfikatory do `.env`.

Jeżeli skonfigurujesz choć jedną rolę w `.env`, tylko osoby z jedną z podanych ról mogą rozpoczynać zmianę. Jeśli nie skonfigurujesz żadnej, dostęp otrzymają administratorzy oraz osoby z uprawnieniem Manage Messages.

## Ważne informacje
- Bot musi działać 24/7, aby wysyłać przypomnienia i pilnować terminów. Po restarcie aktywne zmiany pozostają w bazie, a kontrola jest wznawiana.
- Użytkownicy muszą mieć włączone wiadomości prywatne od członków serwera, inaczej nie będą mogli rozpocząć zmiany.
- SQLite zapisuje dane lokalnie w pliku `staff-time.sqlite`. Wykonuj kopie zapasowe tego pliku.
- Wynik tygodniowy jest zerowany przy braku weryfikacji, ale historia zmian pozostaje w tabeli `shifts` i `audit_log`.
- Projekt jest punktem wyjścia. Przed użyciem na dużym serwerze przetestuj go na serwerze testowym.

## Komendy
- `/setup-panel` – publikuje panel (wymaga Manage Server).
- `/czas-pracy` – pokazuje ranking tygodnia.
