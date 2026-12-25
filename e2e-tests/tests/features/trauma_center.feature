Feature: Patient Rights and Hospital Journey

  This feature follows a patient through the hospital. The feature verifies that the patient's fundamental rights are upheld at each stage of care. It shows how a healthcare facility can verify and uphold patient rights.

  declare set Departments as "Emergency" and "Surgery" and "Recovery" and "General Ward"
  declare set Care Team as "Nurse Rached" and "Dr. Kildare" and "Patient Advocate"
  declare set Fundamental Rights as "Privacy" and "Informed Consent" and "Dignity"

  Wayfare: Hospital Admission
  
  The admissions team registers the patient and activates their department status.
  given {department} status as "Active"
  waypoint Patient is admitted to {department} with variable {department} status is "Active"

  Wayfare: Care Standards
  
  Staff record their commitment to a patient right that needs to be upheld. This wayfare sets the right's status to Respected.
  given {right} status as "Respected"
  waypoint Right to {right} is upheld with variable {right} status is "Respected"
  
  Staff members sign in to indicate they are attending to the patient.
  given {member} status as "Present"
  waypoint Staff {member} is attending with variable {member} status is "Present"

  Wayfare: Patient Safety
  
  Patient safety requires that every fundamental right is upheld.
  waypoint Patient is safe with every right in Fundamental Rights is Right to {right} is upheld
  
  At least one care team member must be present as well.
  waypoint Care Team is assembled with some member in Care Team is Staff {member} is attending

  A waypoint can state a precondition. This waypoint checks that a care team member is attending only when the emergency department is open.
  waypoint Emergency response is covered with if variable Emergency status is "Active" then some member in Care Team is Staff {member} is attending

  Wayfare: Environmental Hygiene
  
  Housekeeping is dispatched to an area that isn't clean.
  given {location} status as "Clean"
  waypoint Cleanup Crew is dispatched to {location} with variable {location} status is "Clean"

  Scenario: The Journey of a Patient
  
  A patient arrives at the hospital and moves through several departments. The patient expects their rights to be honoured at every step of their care.

  Admission to Emergency.
  The patient enters the emergency department and is formally admitted.
  given Emergency status as "Active"
  ensure Patient is admitted to "Emergency"

  Rights Protection.
  If the patient's privacy is pending review, it must be protected.
  given Privacy status as "Unreviewed"
  if variable Privacy status is "Unreviewed" then ensure Right to "Privacy" is upheld
  
  Verify Privacy is respected.
  variable Privacy status is "Respected"

  Right to a Clean Environment.
  The patient has a right to a clean room. Staff must clean the room when it isn't clean.
  given Room 101 status as "Dirty"
  if not that variable Room 101 status is "Clean" then ensure Cleanup Crew is dispatched to "Room 101"
  
  Verify Cleanliness.
  variable Room 101 status is "Clean"

  Surgical Intervention.
  Surgery requires the patient's informed consent before it proceeds.
  given Surgery status as "Active"
  if variable Surgery status is "Active" then ensure Right to "Informed Consent" is upheld
  
  Verify Consent.
  variable Informed Consent status is "Respected"

  Recovery and Staffing.
  The patient must not be left alone during recovery. A nurse or an advocate must be present.
  given Recovery status as "Active"
  given Nurse Rached status as "Present"
  variable Nurse Rached status is "Present" or variable Patient Advocate status is "Present"

  Dignity Assurance.
  The patient's dignity must never be violated.
  ensure Right to "Dignity" is upheld
  not that variable Dignity status is "Violated"

  Final Safety Check.
  The discharge check ensures that every right was upheld, that the care team was present and that the open emergency department was covered.
  ensure Patient is safe
  ensure Care Team is assembled
  ensure Emergency response is covered
