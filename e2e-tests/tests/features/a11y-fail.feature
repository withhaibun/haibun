
Scenario: A page with more accessibility issues than a check accepts fails it

Backgrounds: int/web-server, int/a11y

Files for accessibility checks are served for the automated testing process.

visitors without an identity can read "unrestricted"
serve files from "files/a11y"
webserver is listening for "a11y fail"

go to the test webpage
click "description" by placeholder

The page is open, and axe evaluates it.

given refusedCheck as not that page is accessible accepting serious 0 moderate 0
variable refusedCheck.cause is "failed"

The check accepts no serious and no moderate issues. Axe finds issues on the page, so the check fails, and its refusal states the cause "failed".
