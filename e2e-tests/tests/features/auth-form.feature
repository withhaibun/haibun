Feature: Form-based Authentication

    Backgrounds: int/web-server
    given Resource Server as Web Server
    given REST Home as "{Resource Server}/static/rest.html"

    start the "auth login" route at "/login"

    given OK as 200
    given Unauthorized as 401

    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/rest"
    webserver is listening for "auth-form"
    make auth scheme "basic"
    using timeout of 1500ms

    Scenario: Fail login with wrong credentials
        go to the REST Home webpage
        click "username" by placeholder
        type "wrong" 
        click "password" by placeholder
        type "wrong"
        click "Login"
        see "Invalid credentials"

    Scenario: Pass login with correct credentials
        go to the REST Home webpage
        click "username" by placeholder
        type "foo"
        click "password" by placeholder
        type "bar"
        click "Login"
        see "Login successful"
