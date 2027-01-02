
Scenario: Check against URI xss exploit

    Backgrounds: int/web-server, service/xss

    visitors without an identity can read "unrestricted"
    serve files from "files/xss"
    webserver is listening for "xss"
    accept next dialog to "clicked"
    go to the xss webpage
    not that variable clicked.message exists

    given exploit as "{xss}?;alert('hi')"
    go to the exploit webpage
    The exploit webpage runs the script its address carries, which opens a dialog with the message "hi". The `accept next dialog` step accepts each dialog the page opens and keeps its message in the variable clicked as the dialog opens, so the feature waits until the variable states the message. This check replaces a note that the message wasn't checked, which hid whether the exploit ran (workaround W2-11).
    until variable clicked.message is "hi" within "5s"