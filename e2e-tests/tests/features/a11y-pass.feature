
Scenario: Test accessibility pass

Backgrounds: int/web-server, int/a11y

Files for accessibility checks are served for the automated testing process.

visitors without an identity can read "unrestricted"
serve files from "files/a11y"
webserver is listening for "a11y pass"

go to the test webpage
click "description" by placeholder

The test navigates to the webpage, where the automated accessibility evaluation will take place.

page is accessible accepting serious 9 moderate 9

The settings allow for this number of issues without failing the test. The test should pass because the axe tool identified nine or fewer serious accessibility issues.

take a screenshot

This threshold ensures that while some accessibility issues may be present, they are within an acceptable limit.