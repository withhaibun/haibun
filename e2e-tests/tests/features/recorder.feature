Feature: A recording of a page's interactions

Scenario: A recording writes the lines that reproduce what the page did
    Backgrounds: int/web-server, service/counter, int/counter

    A recording captures the counter page as a person uses it. Each interaction becomes the lines of the steps that reproduce it, in the order the page made them.
    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/counter"
    webserver is listening for "recorder"
    start the "tally" route at "/count"
    create directory at "capture"
    record interactions to "capture/recorded.feature"

    go to the counter webpage
    enter "someone" into user name
    click Submit
    see "someone"
    stop recording

    The file opens with the recording's title. The page's field has no label or placeholder, so the entry locates it by its id, and so does the click on the submit button.
    given recorded as read file "capture/recorded.feature"
    matches recorded.contents with "Recorded Session.*"
    matches recorded.contents with "*go to the \"{counter}\" webpage*enter \"someone\" into page-locator:\"#username\"*"
    matches recorded.contents with "*click page-locator:\"#submit\"*go to the \"{counter URI}?username=someone\" webpage*"
