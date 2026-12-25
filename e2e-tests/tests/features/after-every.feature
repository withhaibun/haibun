Scenario: After-every

given counter as 0
Wayfare: Count a line
given counter as counter + 1
waypoint a line is counted

Scenario: Each line of prose is counted

after every Haibun, a line is counted
variable counter is 0
Each line of prose is a step of Haibun, so the counter is 1 after this line.
This line adds one to the counter as well.
variable counter is 2
