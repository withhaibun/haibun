
Scenario: A form and counter
    Backgrounds: int/web-server, service/counter, int/counter

    This scenario is written twice, here and as counter.feature.ts, so the two ways of writing a feature are shown to describe one run. The two copies aren't redundant: together they are the only proof that gherkin and kireji express the same thing.
    given username as 10 random characters

    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/counter"
    webserver is listening for "counter"
    start the "tally" route at "/count"
    
    go to the counter webpage

    enter username into user name
    click Submit

    given username parameter as BrowserPage:0.query.username
    variable "username parameter" is username
    matches BrowserPage:0.uri with "{counter URI}*"
    see username
    variable BrowserPage:0.cookie.userid is username

