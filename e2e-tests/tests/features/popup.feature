
Scenario: Handle popup window

    Backgrounds: int/web-server, int/popup

    visitors without an identity can read "unrestricted"
    serve files from "files/popup"
    webserver is listening for "popup"
    go to the test webpage
    click "Open popup"

    until matches BrowserPage:1.uri with "*poppedup*" within "5s"
    see "Congratulations"

