"""AI102 weeks 1 to 5: what is said, shown and set. The code is in course_ops.py."""

from lesson_kit import CHECK, S, STEP, TALK, week
from course_ops import CSS, HTML, JS, WORLD

LESSONS = [

# ---------------------------------------------------------------- week 1 ----
week(
 n=1, title="The world is data",
 big_idea="This term you build a text adventure told by AI. Today you meet the world it happens in: one file, full of places, things and people, that your code reads.",
 words=["data", "object", "lookup", "world.js", "Object.keys"],
 can=["Find any place, thing or person in world.js",
      "Say what the AI does in this game, and what it never does",
      "Show a place from the world on the page",
      "Change the game by changing data instead of code"],
 flow=[
  TALK("0:00", "Play the finished game",
       "Open the week 15 game on the projector and play five turns. Type in ordinary sentences. Pick something up, walk somewhere, talk to Mara.",
       "Then type <em>take the golden sword</em>. The game says no. Point at the truth panel on the right: nothing changed.",
       ask=("How much of that did the AI decide?",
            "Nothing. It told the story. Every item, coin and dice roll was decided by code. That split is the whole course, so say it twice.")),
  TALK("0:08", "A new project and two ready-made files",
       "Everyone makes a new <strong>HTML / CSS / JavaScript</strong> project called <em>Gull Rock</em>. They keep it all fifteen weeks.",
       "Press <strong>+ File</strong> twice, to make <code>style.css</code> and <code>world.js</code>. Open <a href=\"week-01.html\">the week 1 page</a>, find those two tabs, press <strong>Copy</strong> on each and paste.",
       "Say out loud that these two are pasted, never typed. Everything else this term they type themselves."),
  TALK("0:16", "Read the world before writing anything",
       "Open <code>world.js</code>. Race, first hand up wins: Where does the game start? What is north of the cliff? Who sells oil, and for how much? What is the crab guarding?",
       "They will find it all without any help. That is the point: good data reads like English.",
       ask=("Where does it say you can walk from the beach to the harbour?",
            "In <code>exits</code>: <code>east: 'harbour'</code>. You want them to notice that the word <code>harbour</code> is also the label of another place further down.")),
  STEP(HTML, "stylelink", "Load the styles", at="0:22", notes=[
       "One line at the very top of <code>index.html</code>. They have done this before."]),
  STEP(HTML, "shell", "The outer box", notes=[
       "The title, and the sentence the course is about. Press Run and the heading appears."]),
  STEP(HTML, "story", "Somewhere for the story", notes=[
       "The left column, with one empty box in it."]),
  STEP(HTML, "composer", "Somewhere to type", notes=[
       "The same form as AI101, with a different word on the button. The last line closes the left column."]),
  STEP(HTML, "close", "Close the boxes", notes=["Two closing tags. Forgetting one is the usual reason a page looks wrong."]),
  STEP(HTML, "scripts", "Load the world, then your code", notes=[
       "Order matters. <code>script.js</code> reads <code>WORLD</code>, so the world has to be loaded first."],
       ask=("What happens if you swap these two lines?",
            "<code>WORLD is not defined</code>, in red, in the Console. Do it, read it, swap them back.")),
  STEP(JS, "hello", "Is the world there?", at="0:34", notes=[
       "Make <code>script.js</code> with <strong>+ File</strong>. Run it, and read the Console: the number should be 7."]),
  STEP(JS, "elements", "Find the boxes", notes=[
       "Three lookups, the same as week 2 of AI101."]),
  STEP(JS, "addline", "Put a line in the story", notes=[
       "AI101 had one of these too. The new part is <code>className</code>, which lets the ready-made styles draw each kind of line differently.",
       "It hands the line back at the end. Nothing uses that until week 5."]),
  STEP(JS, "opening", "The opening scene", notes=[
       "Run it. The beach appears. Read the first line aloud as English: <em>in the world's places, find the one called whatever the start is</em>."],
       ask=("How would you make the game start in the cave?",
            "Change <code>start: 'beach'</code> to <code>start: 'cave'</code> in <code>world.js</code>. One word of data, no code.")),
  TALK("0:52", "Change the world",
       "Four minutes. Everyone rewrites one <code>about</code> in <code>world.js</code> and runs it. Let them be silly.",
       "Name what they just did: they changed the game without changing the program."),
  TALK("0:57", "Homework", "Chapter 1. They add a place of their own."),
 ],
 errors=[
  ("The Console says WORLD is not defined", "Either the two script lines are swapped, or world.js was never pasted in. Check the file exists and is not empty."),
  ("The page is blank, with a red error in world.js", "Something was lost in the paste, usually the first or last line. Copy the whole file again."),
  ("The story box is there but it is empty", "The id in index.html does not match the one in script.js. Check for story, spelled the same in both."),
 ],
 recap=["The world is data: one object, in world.js, holding every place, thing and person.",
        "Square brackets look something up by its label: WORLD.places['beach'].",
        "world.js has to load before script.js, because your code reads it.",
        "You can change the game without changing any code.",
        "The AI will tell the story. Your code will decide what is true."],
 homework=[
  {"task": "Add a place", "detail": "Invent one new place and add it to world.js. Give it everything the other places have: a name, an about, exits, items, coins and people. Then add an exit that leads to it from somewhere else.", "done": "The number in your Console goes up from 7 to 8."},
  {"task": "Draw the map", "detail": "Read the exits in world.js and draw the island on paper, with an arrow for every exit.", "done": "Your map has every place on it, and no arrow goes to nowhere."},
  {"task": "Find the trap", "detail": "One exit in your map is a trap for programmers: change the word harbour to harbor in the beach's exits, and nothing looks wrong. Write down when you think it WOULD go wrong, then change it back.", "done": "You have one sentence explaining it. You will find out if you were right in week 3."},
 ],
 bonus={"title": "Your own opening line", "body": "Add a second addLine under the first one, with a sentence of your own that sets the scene. Try changing the word 'story' to 'fact' or 'win', and see what the styles do with it."},
 slides=[
  S("The Lamp on Gull Rock", "You are building a text adventure", "You can type anything, in your own words", "An AI tells the story", "But the AI is not in charge. You are.", sub="15 weeks, one game"),
  S("The AI tells the story", "It is good with words", "It is very bad at keeping track of what is true", "So your code keeps track, and the AI only talks", sub="Your code decides what is true",
    vis={"kind": "tiles", "parts": ["you type", "code decides", "AI tells"], "cap": "Your code decides what happened. Then the AI tells it as a story."}),
  S("Two files come ready-made", "+ File: style.css, then paste it in", "+ File: world.js, then paste it in", "Both are on the week 1 page, with a Copy button", "Everything else this term, you type", given=[(CSS, "given"), (WORLD, "given")]),
  S("Read the world", "Where does the game start?", "What is north of the cliff?", "Who sells oil, and for how much?", "What is the crab guarding?", sub="Open world.js and race"),
  S("Build the page", "The top of the page", "A box for the story", "A box to type in", code=[(HTML, "stylelink"), (HTML, "shell"), (HTML, "story"), (HTML, "composer"), (HTML, "close")]),
  S("Load the world first", "script.js reads the world", "So the world has to be there already", code=[(HTML, "scripts")]),
  S("Now make script.js", "+ File: script.js", "Four small pieces, and the beach appears", code=[(JS, "hello"), (JS, "elements"), (JS, "addline"), (JS, "opening")]),
  CHECK("Checkpoint: you are on the beach", "Press Run. You should see the title, and a story box that says 'Pebble Beach. Grey pebbles and cold surf...'. The Console should say: Places in my world: 7. Pressing Go does nothing yet."),
  S("Your turn", "Rewrite one 'about' in world.js", "Press Run", "You changed the game without changing the code", sub="Four minutes"),
 ]),

# ---------------------------------------------------------------- week 2 ----
week(
 n=2, title="The truth",
 big_idea="Games need to remember things: where you are, what you have, how hurt you are. Today you put all of it in one object. If something is not in there, it is not true.",
 words=["state", "truth", "object", "let", "join"],
 can=["Keep everything that can change in one object",
      "Turn that object into a sentence, and into a panel",
      "Change the truth by hand and watch the game follow",
      "Say why the truth belongs in one place"],
 flow=[
  TALK("0:00", "What does a game have to remember?",
       "Ask the room, and write every answer on the board: where you are, your health, your coins, what you are carrying, which doors are open.",
       "Circle the ones that change while you play. Those are what today is about. The name of the beach never changes, so it stays in <code>world.js</code>.",
       ask=("The crab's name, and the crab's health. Which one belongs in the world, and which one changes?",
            "The name is in the world for good. The health changes. This is the line between the two objects, and it comes back in weeks 4 and 9.")),
  TALK("0:08", "One object, one truth",
       "Draw one box on the board and call it <code>game</code>. Put four labels in it: place, health, coins, carrying.",
       "Say the rule: <strong>if it is not in the box, it is not true.</strong> In five weeks the AI will say all sorts of things. The box is how you know which of them happened."),
  STEP(HTML, "panel", "A second column, for the truth", at="0:14", notes=[
       "It goes after the left column, above the closing tags. Every <code>strong</code> is empty, because code fills it in."]),
  STEP(HTML, "panelend", "Close the column", notes=["One closing tag. In week 10 something goes just above it."]),
  STEP(JS, "state", "The truth", at="0:22", notes=[
       "Four labels and four values. Every one ends in a comma, even the last, so adding another later is easy."],
       ask=("Why is <code>carrying</code> square brackets, when <code>coins</code> is just a number?",
            "You carry several different things, so it is a list. Coins are all the same, so a count will do. Week 4 depends on this difference.")),
  STEP(JS, "describe", "Turn the truth into a sentence", notes=[
       "It looks up the place, starts a sentence with it, and adds the exits on the end. <code>join</code> puts the commas in."]),
  STEP(JS, "elements", "Find the new boxes", at="0:36", notes=[
       "Four more lookups, under the ones from last week.",
       "The last of the four."]),
  STEP(JS, "status", "Fill in the panel", notes=[
       "Four lines, one for each box. The last one needs <code>||</code>, because an empty list joins up into nothing at all."]),
  STEP(JS, "opening", "Use them both", notes=[
       "The two old lines go and two new ones replace them. Run it. The panel fills in."]),
  TALK("0:48", "Lie to the game",
       "Change <code>place: WORLD.start</code> to <code>place: 'cave'</code> and run. The story, the panel and the exits all follow. Then try <code>health: 3</code>, and <code>carrying: ['oar', 'key']</code>.",
       "Nobody had to change the panel. It only ever shows the truth, so changing the truth is enough.",
       ask=("If you had typed the word Cave in five different places instead, what could go wrong?",
            "You would miss one, and the game would disagree with itself. One truth in one place is a rule grown-up programmers fight about for a living.")),
  TALK("0:57", "Homework", "Chapter 2. Put <code>place</code> back to <code>WORLD.start</code> before they go."),
 ],
 errors=[
  ("Cannot read properties of undefined (reading 'name')", "game.place is not the label of a real place. Labels are the small words, like cave, not the names, like Sea Cave."),
  ("The panel is underneath the story instead of beside it", "It landed outside the layout box. It goes after the closing section tag and before the closing div."),
  ("Cannot access 'game' before initialization", "The opening is above the object. The opening always stays at the very bottom of script.js."),
 ],
 recap=["Everything that can change lives in one object, called game.",
        "Things that never change stay in world.js.",
        "The panel shows the truth. It never decides anything.",
        "join turns a list into a sentence, with commas between.",
        "Change the truth, and everything that shows it follows."],
 homework=[
  {"task": "Three lies", "detail": "Change one thing in the game object, press Run, and write down everything on the page that changed. Do it three times, with three different things. Then put them all back.", "done": "You have three lists, and the game starts on the beach again."},
  {"task": "Better words", "detail": "Change describeHere so it sounds like you wrote it. Try 'You are standing at' in front of the name, or 'You can go:' instead of 'Exits:'.", "done": "The opening line of your game is different from everyone else's."},
  {"task": "Plan a fifth thing", "detail": "Think of one more thing your game could remember, such as how tired you are, or what time it is. Write down its label, what it starts at, and what would change it.", "done": "One label, one starting value, and one thing that changes it."},
 ],
 bonus={"title": "Hearts", "body": "Change the health line so it shows hearts instead of a number. 'x'.repeat(game.health) makes a row of x's, and there is a heart on your emoji keyboard."},
 slides=[
  S("What does a game have to remember?", "Where you are", "How hurt you are", "What you have", "Those change while you play. The name of the beach does not."),
  S("If it is not in the box, it is not true", "One object, called game", "Everything that can change is inside it", "In week 5 the AI will start talking. This is how you will know what is real.", sub="The truth",
    vis={"kind": "card", "rows": [["place", "beach"], ["health", "10"], ["coins", "0"]], "cap": "One object holds the truth. Everything else just reads it."}),
  S("A panel for the truth", "It goes beside the story", "It starts empty. Your code fills it in.", code=[(HTML, "panel"), (HTML, "panelend")]),
  S("Now write the truth down", "Four labels, four values", "Then one function that says it as a sentence", code=[(JS, "state"), (JS, "describe")]),
  S("Show it", "Find the boxes, fill them in, use them", code=[(JS, "elements"), (JS, "status"), (JS, "opening")]),
  CHECK("Checkpoint: the truth panel", "Press Run. On the right: Pebble Beach, Health 10 / 10, Coins 0, Carrying nothing. The story now ends with 'Exits: north, east.'"),
  S("Your turn: lie to the game", "Change place to 'cave'", "Change health to 3", "Change carrying to ['oar', 'key']", "Run it. Then put it all back.", sub="Nobody has to fix the panel. Why not?"),
 ]),

# ---------------------------------------------------------------- week 3 ----
week(
 n=3, title="Rules nobody can argue with",
 big_idea="Today you can walk. You write the rules of the game as code that says what really happened, and you find out how annoying a computer is when it only understands two words.",
 words=["rule", "action", "fact", "split", "turn"],
 can=["Write a rule that can say no",
      "Send every action through one function",
      "Cut a sentence into words",
      "Explain why 'please go north' does not work yet"],
 flow=[
  TALK("0:00", "Yes, no, and what really happened",
       "One student is the player, and you are the game, with the map on the board. They give orders. You answer with one plain sentence: <em>You go north to Cliff Path.</em> Or: <em>You cannot go west from here.</em>",
       "Keep it boring on purpose. No description, no drama, just what happened. Those plain sentences are called <strong>facts</strong>, and every rule in the game hands one back.",
       ask=("The player says 'I go west', and there is nothing west. What do I change in the box?",
            "Nothing at all. A rule that says no changes nothing. That is the behaviour the first rule of today's code has to have.")),
  STEP(JS, "walk", "The first rule", at="0:10", notes=[
       "Look up where you are, look up what is that way, and say no if there is nothing. Point at <code>game.place = next</code>: in the whole project, this is the only line that can move you."],
       ask=("What does it hand back, whatever happens?",
            "A sentence. Every rule does. In week 5 those sentences are what the AI is given to work with.")),
  STEP(JS, "runtool", "One door for every action", at="0:20", notes=[
       "Give it a name and some details, and it runs the right rule. Today there are two. By week 12 there will be ten."]),
  STEP(JS, "choose", "Work out what you typed", at="0:26", notes=[
       "<code>split</code> cuts the sentence at the spaces. The first word is the action, and the second is the detail. Say now that this function has a short life: in week 7 it gets replaced by something cleverer."]),
  STEP(JS, "turn", "One turn", notes=[
       "Decide, show the facts, update the panel. It is marked <code>async</code> already, because in two weeks it has to wait for the AI."]),
  STEP(JS, "submit", "Make the button work", at="0:38", notes=[
       "The same listener as AI101.",
       "The last line plays the turn. Run it and type <code>move north</code>."]),
  TALK("0:46", "Walk the island",
       "Everyone walks from the beach to the lighthouse door and back, with <code>move north</code> and so on. Anyone who added a place in week 1 should visit it.",
       "Then: <code>please go north</code>. <em>Nothing happens.</em> Then <code>walk north</code>. <em>Nothing happens.</em> Let them be annoyed.",
       ask=("Why does it not understand 'please go north'?",
            "The first word is 'please', and there is no rule called please. You want somebody to say it only understands the exact words we told it. Then ask what in this building understands any words at all. That is week 7.")),
  TALK("0:54", "Break a rule on purpose",
       "Delete the <code>if (!next)</code> line and walk west off the beach. The whole game falls over. Put it back.",
       "A rule that cannot say no is not a rule."),
  TALK("0:58", "Homework", "Chapter 3."),
 ],
 errors=[
  ("Everything says Nothing happens", "They typed one word, or a word that is not a rule. It has to be move north, with the word move first."),
  ("It says You cannot go North from here", "There are capital letters somewhere. Check toLowerCase is in chooseActions, and that the exits in world.js are in small letters."),
  ("The page reloads when they press Go", "preventDefault is missing, or the submit listener has an error above it. Read the Console."),
 ],
 recap=["A rule is a function that says what really happened.",
        "A rule can say no, and then nothing changes.",
        "runTool is the one door every action goes through.",
        "split cuts a sentence into a list of words.",
        "The computer only understands the exact words you told it about."],
 homework=[
  {"task": "Walk everywhere", "detail": "Visit every place in your world, including the one you added. Write down the shortest list of moves that does it.", "done": "Your list starts on the beach and reaches every place."},
  {"task": "Add a rule", "detail": "Add a new line to runTool so that typing 'shout' gives back 'Your voice echoes off the cliff.' Nothing else changes.", "done": "Typing shout works, and typing dance still says Nothing happens."},
  {"task": "Ways to say it", "detail": "Write down ten different ways a person might ask to go north. Test them all. Count how many work.", "done": "Ten sentences and a score. Keep it: in week 7 you will test all ten again."},
 ],
 bonus={"title": "Short cuts", "body": "Make a single letter work: if the player types n, change it to 'move north' before it is split up. Then do the other directions."},
 slides=[
  S("Yes, no, and what really happened", "You say what you want to do", "The rule checks whether you can", "Then it says what REALLY happened", sub="A rule hands back one plain sentence"),
  S("The first rule", "Look up where you are", "Look up what is that way", "Nothing there? Say no, and change nothing.", code=[(JS, "walk")],
    vis={"kind": "fork", "cond": "a way north?", "yes": "you move", "no": "you stay", "cap": "A rule can say no. When it does, nothing changes."}),
  S("One door for every action", "Every action goes through runTool", "Today it knows two. By week 12 it knows ten.", code=[(JS, "runtool")]),
  S("What did you type?", "Cut the sentence at the spaces", "First word: what to do", "Second word: which way", code=[(JS, "choose")]),
  S("Play a turn", "Decide, show what happened, update the panel", code=[(JS, "turn"), (JS, "submit")]),
  CHECK("Checkpoint: you can walk", "Press Run and type: move north. You should see 'You go north to Cliff Path.' and the panel should say Cliff Path. Type: move west, then move west again. The second one should say you cannot."),
  S("Now try these", "please go north", "walk north", "north", "What goes wrong, and why?", sub="Be ready to explain"),
 ]),

# ---------------------------------------------------------------- week 4 ----
week(
 n=4, title="Taking things",
 big_idea="Every place has things lying in it, and you can pick them up. That means moving something from one list to another, and never letting it be in two places at once.",
 words=["list", "copy", "map", "find", "splice"],
 can=["Move something from one list to another",
      "Copy a list so the original stays safe",
      "Match words a person typed to a thing in the game",
      "Say why coins need a different rule"],
 flow=[
  TALK("0:00", "Where is the oar?",
       "Hold up a ruler. It is the oar. Put it on the desk: it is in the harbour. Pick it up: now where is it? It cannot be in both places.",
       "Picking something up is two jobs. Take it <em>out</em> of one list, and put it <em>in</em> to another. Do only the first and the oar vanishes. Do only the second and there are two oars.",
       ask=("If I forget to take it off the desk's list, what happens when I pick it up again?",
            "You get another one, and another. Duplicating items is a real bug in real games, and now they know what causes it.")),
  STEP(JS, "state", "Two new things to keep track of", at="0:08", notes=[
       "Two more labels inside the game object.",
       "Then a loop that copies the starting things out of the world. The three dots make a <em>copy</em>. Without them, taking the oar would take it out of <code>world.js</code> as well."],
       ask=("Why copy it, instead of using the list in world.js directly?",
            "world.js says how the game STARTS. If taking the oar changed it, nothing would remember where the oar began.")),
  STEP(JS, "thingshere", "What is lying here?", at="0:18", notes=[
       "<code>map</code> swaps each short id for its full name. Coins are only a number, so they get a line of their own."]),
  STEP(JS, "describe", "Say so", notes=["One line, above the exits. Run it, and the beach mentions its coin."]),
  STEP(JS, "finditem", "Which thing do you mean?", at="0:26", notes=[
       "<em>The iron key</em>, <em>that key</em> and <em>key</em> should all work. It looks for the short id anywhere inside what was said."]),
  STEP(JS, "take", "Pick it up", at="0:32", notes=[
       "Coins first. They are a pile, so you scoop up the lot.",
       "Then everything else. Stop on the <code>if</code>: not in the list means you cannot have it, and no amount of clever wording gets past that.",
       "The two jobs from the start of the hour: out of one list, into the other."]),
  STEP(JS, "runtool", "Put it behind the door", notes=["One more line in <code>runTool</code>."]),
  STEP(JS, "choose", "Let the second word be a thing", notes=[
       "The same word gets sent as both, and each rule uses the one it needs."]),
  TALK("0:50", "Treasure hunt",
       "First person with the oar, the key and four coins in the panel wins. They will also take the lens straight out of the crab's cave, because nothing stops them yet. Week 9 does.",
       "Then type <code>take sword</code>.",
       ask=("Could you get a golden sword into your carrying list by typing?",
            "No. The only line that adds to that list is after the check, and there is no sword. Hold on to this: in week 7 an AI does the typing, and it cannot get one either.")),
  TALK("0:57", "Homework", "Chapter 4."),
 ],
 errors=[
  ("It says There is no undefined here", "They typed take on its own, with nothing after it. The second word is missing."),
  ("You can take the same thing over and over", "The splice line is missing or has a typo, so the thing never leaves the place."),
  ("game.items[game.place] is undefined", "The loop that copies the starting things is missing, or sits above the game object instead of under it."),
 ],
 recap=["Taking something moves it: out of one list, into another.",
        "Three dots copy a list, so the original stays safe.",
        "map turns every item in a list into something else.",
        "find hands back the first item that passes a test.",
        "If a thing is not in the list, no words can get it."],
 homework=[
  {"task": "Hide a treasure", "detail": "Invent a new thing. Add it to items in world.js with a short id and a full name, then put its id in the items list of one place.", "done": "You can find it, take it, and see it in the panel."},
  {"task": "Trace it on paper", "detail": "You are in the harbour and you type: take oar. Write down every line of take that runs, in order, and what each one does.", "done": "Your list ends with the sentence that appears on the page."},
  {"task": "Make the bug", "detail": "Delete the line with splice in it, press Run, and take the oar three times. Write down what the panel says. Put the line back.", "done": "You can explain in one sentence where the extra oars came from."},
 ],
 bonus={"title": "Too heavy", "body": "Nobody can carry everything. Make take refuse if you are already carrying three things. You need one if, and game.carrying.length."},
 slides=[
  S("Where is the oar?", "On the desk, or in my hand?", "It cannot be in both", "Taking something is TWO jobs: out of one list, into another"),
  S("Things lie around", "Each place keeps its own list", "We copy the lists out of the world, so the world stays safe", code=[(JS, "state")]),
  S("What can you see?", "Turn each short id into a proper name", code=[(JS, "thingshere"), (JS, "describe")]),
  S("Which thing do you mean?", "'the iron key', 'that key' and 'key' are all the same thing", code=[(JS, "finditem")]),
  S("Take it", "Coins first, because they are a pile", "Then everything else", "Not in the list? Then you cannot have it.", code=[(JS, "take")]),
  S("Plug it in", "One line in runTool, one line in chooseActions", code=[(JS, "runtool"), (JS, "choose")]),
  CHECK("Checkpoint: you can pick things up", "Press Run. Type: take coin. Then: move east, take oar. The panel should say Coins 1, Carrying oar. Type take oar again: it should say there is no oar here."),
  S("Treasure hunt", "The oar, the key, and four coins", "First full panel wins", "Then try: take sword", sub="Go!"),
 ]),

# ---------------------------------------------------------------- week 5 ----
week(
 n=5, title="The storyteller",
 big_idea="Today the AI joins in. Your code decides what really happened, and then hands it to the AI with one instruction: tell this, and make nothing up.",
 words=["narrator", "system message", "facts", "temperature", "invented"],
 can=["Send one request to the school AI from one function",
      "Write instructions that stop the AI making things up",
      "Explain why the AI goes last",
      "Show a failure kindly instead of freezing"],
 flow=[
  TALK("0:00", "Two people, one story",
       "Two volunteers. One is the <strong>rulebook</strong> and may only say plain facts. The other is the <strong>storyteller</strong> and has to make them exciting. You say: <em>I go north.</em> Rulebook: <em>You go north to Cliff Path.</em> Storyteller: go.",
       "Let the storyteller get carried away. Sooner or later they invent something, such as a dragon or a sword. Stop them there.",
       ask=("The storyteller just gave me a sword. Do I have a sword?",
            "No. Look in the box. The rulebook never said it. This is the problem the next ten weeks are about.")),
  TALK("0:08", "What AI101 already taught you",
       "Four quick questions, hands up: What is a system message? What does <code>fetch</code> do? What is temperature? What happens off the school network?",
       "They know all of this. Today's request is one function, and every request in the game goes through it."),
  STEP(JS, "config", "Where the AI lives", at="0:12", notes=[
       "The same two lines as AI101. They can copy their own key across from their old project."]),
  STEP(JS, "askai", "One function for every request", at="0:16", notes=[
       "Pack the parcel. It has a label and a body, and <code>...extra</code> tips in any settings.",
       "Send it, read the answer, and pass on the reason if the server says no."]),
  STEP(JS, "narrator", "The storyteller's job", at="0:26", notes=[
       "Four sentences of plain English. Read them aloud. The third one is the most important line in the project."],
       ask=("Why say it twice, once as 'only the facts' and once as 'never add'?",
            "Models follow instructions better when they are told both what to do and what not to do. They will test it in ten minutes by taking those lines out.")),
  STEP(JS, "narrate", "Tell the story", at="0:32", notes=[
       "Two messages: the job, and then what happened. What you tried and what really happened are <em>different things</em>, and it is told both.",
       "Hand the story back."]),
  STEP(JS, "turn", "The AI goes last", notes=[
       "Two lines, after the panel is up to date. By the time the AI hears about it, it has already happened."]),
  STEP(JS, "elements", "Find the Go button", at="0:40", notes=["One more lookup."]),
  STEP(JS, "submit", "Wait nicely", notes=[
       "Refuse to start a second turn while the first one is still going.",
       "Switch the button off, show a waiting line, and be ready for it to fail. <code>await takeTurn(text)</code> is a line they already have: push it in.",
       "Tidy up, whether it worked or not."]),
  TALK("0:48", "Let it lie",
       "Swap the last two lines of <code>NARRATOR</code> for one: <code>'Make it as exciting as you can.';</code> Run it, type <code>look</code>, and walk about. Collect what it invents on the board.",
       "Then point at the panel. Not one of those things is in it. Put the two lines back.",
       ask=("It said you found a lantern. Where is the lantern?",
            "Nowhere. It is only words. Your code never heard about it, so it did not happen. They can now say exactly why the AI goes last.")),
  TALK("0:57", "Homework", "Chapter 5. The story needs the school network. The rules work anywhere."),
 ],
 errors=[
  ("The story says Failed to fetch", "They are not on the school network, or the address has a typo. The facts still appear, because those are their own code."),
  ("The story says the key is not on the roster", "The key is missing a character, or still says put-your-own-key-here. Copy it again."),
  ("Nothing but Nothing happens", "They typed a whole sentence. The story is AI now, but the commands are still two words until week 7."),
 ],
 recap=["Your code decides what happened. Then the AI tells it.",
        "The AI is given the facts and told to add nothing.",
        "Anything the AI invents is only words: it is not in the truth.",
        "Every request goes through one function, askAI.",
        "If a request fails, show the reason and let the player carry on."],
 homework=[
  {"task": "A different storyteller", "detail": "Write three versions of the NARRATOR's second sentence: one for a spooky story, one for a funny one, and one of your own. Bring them to class and try all three.", "done": "Three sentences, and a favourite to test."},
  {"task": "Fact or fiction", "detail": "Here is a fact: 'You take a heavy wooden oar.' Write two stories about it, one that adds nothing and one that cheats. Underline the cheating.", "done": "Two short stories, and at least two things underlined in the second."},
  {"task": "Why last?", "detail": "Imagine the AI went FIRST, told the story, and your code had to make it true. Write down one thing that would go wrong.", "done": "One clear example, in a sentence or two."},
 ],
 bonus={"title": "Turn it up", "body": "Change the temperature from 0.8 to 0, and play the same three turns. Then try 1.5. Which one tells the better story? Which one starts making things up?"},
 slides=[
  S("The rulebook and the storyteller", "The rulebook says what happened", "The storyteller makes it exciting", "The storyteller must never make things up", "Your code is the rulebook. The AI is the storyteller."),
  S("The AI goes last", "First your code decides", "Then the panel updates", "Only then does the AI hear about it", sub="By then it has already happened",
    vis={"kind": "machine", "in": "facts", "label": "the AI", "out": "story", "cap": "Plain facts go in. A story comes out. The truth never changes."}),
  S("Talk to the school AI", "The same address and key as AI101", "One function that every request goes through", code=[(JS, "config"), (JS, "askai")]),
  S("Write the storyteller's job", "Plain English", "Say what to do, and what NOT to do", code=[(JS, "narrator"), (JS, "narrate"), (JS, "turn")]),
  S("Wait nicely", "The AI takes a second or two", "Switch off the button, show a waiting line, be ready for it to fail", code=[(JS, "elements"), (JS, "submit")]),
  CHECK("Checkpoint: it tells the story", "Press Run and type: move north. First the plain fact appears, then a moment later the AI's story about it. On the school network the story is live. Anywhere else you see the fact, and a line that says why the AI did not answer."),
  S("Let it lie", "Take out the ONLY line and the Never line", "Put this in instead: 'Make it as exciting as you can.';", "Play five turns. What did it invent?", "Is any of it in the panel?", sub="Then put them back"),
 ]),
]
