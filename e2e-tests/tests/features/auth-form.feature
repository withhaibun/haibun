Feature: Form-based Authentication

    Backgrounds: int/web-server
    set Resource Server to Web Server
    compose REST Home with {Resource Server}/static/rest.html

    start the "auth login" route at "/login"

    set OK to 200
    set Unauthorized to 401

    serve files at "/static" from "rest"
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
