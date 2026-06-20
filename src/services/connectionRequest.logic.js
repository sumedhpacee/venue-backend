/**
 * Pure decision for what a swipe should produce, given the current relationship
 * facts between the actor and the target. No DB access — fully unit-testable.
 *
 * Priority encodes "Super Like > Like > Pass": any positive action (like/superlike)
 * toward someone who already wants to connect produces an instant connection.
 *
 * @param {object} f
 * @param {"like"|"pass"|"superlike"} f.direction          the swipe being performed
 * @param {boolean} f.alreadyConnected                      a connection already exists
 * @param {boolean} f.targetRequestedMe                     target has a PENDING request to me
 * @param {boolean} f.targetLikesMe                         target has a like/superlike toward me
 * @param {null|"pending"|"accepted"|"declined"} f.myExistingRequestStatus  my request to target
 * @returns {{ outcome: "already_connected"|"recorded"|"accept_incoming"|"mutual_match"|"new_request" }}
 */
export const decideSwipeOutcome = ({
  direction,
  alreadyConnected,
  targetRequestedMe,
  targetLikesMe,
  myExistingRequestStatus,
}) => {
  if (alreadyConnected) return { outcome: "already_connected" };
  if (direction === "pass") return { outcome: "recorded" };

  // direction is "like" or "superlike"
  if (targetRequestedMe) return { outcome: "accept_incoming" };
  if (targetLikesMe) return { outcome: "mutual_match" };

  if (direction === "superlike") {
    if (myExistingRequestStatus === "declined") return { outcome: "recorded" };
    return { outcome: "new_request" };
  }
  return { outcome: "recorded" };
};
