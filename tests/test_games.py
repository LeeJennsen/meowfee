"""Live games with friends: who can be invited, and who a match's moves reach."""

from .conftest import H, user
from .test_rooms import befriend, person


def game_msgs(ws, n=1):
    """The next n game messages on this socket (other live traffic skipped)."""
    got = []
    while len(got) < n:
        m = ws.receive_json()
        if m.get("t") == "game":
            got.append(m)
    return got


def settle(ws):
    """Wait until the server has handled everything this socket sent so far; the game
    messages that arrived meanwhile."""
    ws.send_json({"t": "ping"})
    seen = []
    while (m := ws.receive_json()).get("t") != "pong":
        if m.get("t") == "game":
            seen.append(m)
    return seen


def test_invite_a_friend_and_play(client):
    a, b = person("gmA"), person("gmB")
    befriend(a, b)
    with a[0].websocket_connect("/ws") as aws, b[0].websocket_connect("/ws") as bws:
        aws.send_json({"t": "game", "type": "invite", "g": "ttt", "to": b[1]})
        (sent,) = game_msgs(aws)
        (got,) = game_msgs(bws)
        assert sent["type"] == "invited" and sent["to"] == b[1] and sent["peer"]["id"] == b[1]
        assert got["type"] == "invite" and got["gid"] == sent["gid"] and got["from"] == a[1]
        assert got["g"] == "ttt" and got["peer"]["id"] == a[1]
        gid = got["gid"]
        # moves go to the other player, stamped with the sender's real id
        bws.send_json({"t": "game", "gid": gid, "g": "chess", "type": "move", "move": 4, "from": 999})
        (mv,) = game_msgs(aws)
        assert mv["type"] == "move" and mv["move"] == 4 and mv["from"] == b[1] and mv["g"] == "ttt"
        aws.send_json({"t": "game", "gid": gid, "type": "move", "move": 0, "to": 12345})
        (mv,) = game_msgs(bws)
        assert mv["from"] == a[1] and "to" not in mv
        # an unknown message type is not passed on
        aws.send_json({"t": "game", "gid": gid, "type": "rtc", "sdp": "x"})
        aws.send_json({"t": "game", "gid": gid, "type": "hello"})
        (mv,) = game_msgs(bws)
        assert mv["type"] == "hello"


def test_strangers_and_blocked_people_cant_be_invited(client):
    a, b, c = person("gnA"), person("gnB"), person("gnC")
    befriend(a, c)
    with a[0].websocket_connect("/ws") as aws, b[0].websocket_connect("/ws") as bws:
        # not friends: refused, and b hears nothing
        aws.send_json({"t": "game", "type": "invite", "g": "c4", "to": b[1]})
        (no,) = game_msgs(aws)
        assert no["type"] == "unavailable" and no["to"] == b[1]
        # nor yourself, nor a bad game key
        aws.send_json({"t": "game", "type": "invite", "g": "c4", "to": a[1]})
        assert game_msgs(aws)[0]["type"] == "unavailable"
        aws.send_json({"t": "game", "type": "invite", "g": "<b>x</b>", "to": c[1]})
        assert settle(aws) == []
        # a friend request alone isn't a friendship
        assert a[0].post(f"/api/social/friends/{b[1]}/request", headers=H).status_code == 200
        aws.send_json({"t": "game", "type": "invite", "g": "c4", "to": b[1]})
        assert game_msgs(aws)[0]["type"] == "unavailable"
        bws.send_json({"t": "game", "type": "invite", "g": "c4", "to": a[1]})
        assert game_msgs(bws)[0]["type"] == "unavailable"
        assert settle(bws) == []  # none of a's invites reached b
    # blocked: a friend who blocked you can't be invited (and the block ended the friendship)
    with c[0].websocket_connect("/ws") as cws:
        assert c[0].post(f"/api/social/block/{a[1]}", headers=H).status_code == 200
        with a[0].websocket_connect("/ws") as aws:
            aws.send_json({"t": "game", "type": "invite", "g": "ttt", "to": c[1]})
            assert game_msgs(aws)[0]["type"] == "unavailable"
            settle(aws)
        cws.send_json({"t": "game", "type": "invite", "g": "ttt", "to": a[1]})
        assert game_msgs(cws)[0]["type"] == "unavailable"


def test_third_parties_cant_join_or_inject_moves(client):
    a, b, x = person("gtA"), person("gtB"), person("gtX")
    befriend(a, b)
    befriend(x, b)  # even a friend of one of the players
    with (
        a[0].websocket_connect("/ws") as aws,
        b[0].websocket_connect("/ws") as bws,
        x[0].websocket_connect("/ws") as xws,
    ):
        aws.send_json({"t": "game", "type": "invite", "g": "chess", "to": b[1]})
        gid = game_msgs(aws)[0]["gid"]
        game_msgs(bws)
        # x knows the gid but isn't in the match: nothing reaches either player
        xws.send_json({"t": "game", "gid": gid, "type": "move", "move": "e2e4"})
        xws.send_json({"t": "game", "gid": gid, "type": "move", "move": "e2e4", "from": a[1]})
        xws.send_json({"t": "game", "gid": "nope", "type": "move", "move": "e2e4"})
        assert settle(xws) == []
        assert settle(bws) == [] and settle(aws) == []
        aws.send_json({"t": "game", "gid": gid, "type": "move", "move": "d2d4"})
        (mv,) = game_msgs(bws)
        assert mv["move"] == "d2d4" and mv["from"] == a[1]
        bws.send_json({"t": "game", "gid": gid, "type": "move", "move": "d7d5"})
        (mv,) = game_msgs(aws)
        assert mv["move"] == "d7d5" and mv["from"] == b[1]


def test_unfriending_ends_the_match(client):
    a, b = person("guA"), person("guB")
    befriend(a, b)
    with a[0].websocket_connect("/ws") as aws, b[0].websocket_connect("/ws") as bws:
        aws.send_json({"t": "game", "type": "invite", "g": "ttt", "to": b[1]})
        gid = game_msgs(aws)[0]["gid"]
        game_msgs(bws)
        assert b[0].post(f"/api/social/block/{a[1]}", headers=H).status_code == 200
        aws.send_json({"t": "game", "gid": gid, "type": "move", "move": 1})
        (end,) = game_msgs(aws)
        assert end["type"] == "ended"
        # and the match is gone for good, even from the blocker's side
        bws.send_json({"t": "game", "gid": gid, "type": "move", "move": 2})
        assert settle(bws) == []
        assert settle(aws) == []


def test_partner_games_still_relay(pair):
    a, b = pair
    with a.websocket_connect("/ws") as aws, b.websocket_connect("/ws") as bws:
        aws.send_json({"t": "game", "g": "ttt", "type": "invite"})
        (got,) = game_msgs(bws)
        assert got["type"] == "invite" and got["g"] == "ttt" and "gid" not in got


def test_someone_without_a_partner_reaches_nobody(client):
    lone, other = user("glA"), user("glB")
    with lone.websocket_connect("/ws") as lws, other.websocket_connect("/ws") as ows:
        lws.send_json({"t": "game", "g": "ttt", "type": "state", "state": {}})
        assert settle(lws) == []
        assert settle(ows) == []
