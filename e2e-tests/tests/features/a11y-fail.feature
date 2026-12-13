Scenario: Test accessibility pass

Backgrounds: int/web-server, int/a11y

Files for accessibility checks are served for the automated testing process.

serve files from "a11y"
webserver is listening for "a11y fail"

go to the test webpage
click "description" by placeholder

The test navigates to the webpage, where the automated accessibility evaluation will take place.

set refusedCheck from not that page is accessible accepting serious 0 and moderate 0
variable refusedCheck.cause is "failed"

The settings allow for this number of issues without failing the test. The test should pass because the axe tool identified nine or fewer serious accessibility issues.

This threshold ensures that while some accessibility issues may be present, they are within an acceptable limit.
