describe("Studio AI Assistant", () => {
  const MCP_CLIENT = /\/client$/;
  const PVL = /\/-\/pvl\//;
  // The literal $& catches a string replacer anywhere between reply and PVL.
  const ADDED_LINE = '  <p class="studio-e2e-ai">Added by AI $&</p>';

  let studioPath = "/";
  let itemZUID = "";
  let modelZUID = "";
  let viewZUID = "";
  let viewFileName = "";
  let otherPath = "/";
  const seededPages = [];

  before(() => {
    cy.task("seed:content", "fixtures/studio.json").then(
      ({ model, items, view }) => {
        itemZUID = items[0].meta.ZUID;
        modelZUID = model.ZUID;
        studioPath = `/${items[0].web.pathPart}`;
        seededPages.push(items[0]);
        viewZUID = view?.ZUID || "";
        viewFileName = view?.fileName || "";
        expect(viewZUID, "seeded view").to.match(/^11-/);
      }
    );
    cy.task("seed:content", "fixtures/studio.json").then(({ items }) => {
      otherPath = `/${items[0].web.pathPart}`;
      seededPages.push(items[0]);
    });
  });

  // Waits for the page's view list too, so a test that visits again never
  // aborts a request an intercept of its own has caught.
  const visitStudio = (onBeforeLoad = () => {}) => {
    cy.intercept("GET", "**/v1/web/views?status=dev").as("webViews");
    cy.waitOn("/v1/content/models**", () => {
      cy.visit(`/studio?path=${studioPath}`, { onBeforeLoad });
    });
    cy.wait("@webViews");
  };

  // The search index is eventually consistent, and Studio resolves its page
  // with one path search. A page seeded moments ago can be missing from it, and
  // opens as "Preview only" with no AI button. Fills in a seeded page only when
  // the search came back empty; a wrong hit is left to fail.
  const indexSeededPages = () =>
    cy.intercept(
      { method: "GET", url: "**/search/items**", query: { field: "path" } },
      (req) =>
        req.continue((res) => {
          const data = res.body?.data;
          const page = seededPages.find(
            (item) => req.query.q.replace(/^\/|\/$/g, "") === item.web.pathPart
          );
          if (page && Array.isArray(data) && data.length === 0) {
            data.push(page);
          }
        })
    );

  beforeEach(() => {
    cy.stubStaffUser();
    indexSeededPages();
    // Refuses any upload a test's own stub does not catch, so none reaches
    // the real media library. Registered first, so a test's stub wins.
    cy.intercept("POST", "**/upload/**", { statusCode: 500 }).as(
      "unstubbedUpload"
    );
    visitStudio();
  });

  const mcpReply = (actions) => ({
    data: `\`\`\`json\n${JSON.stringify(actions)}\n\`\`\``,
    message: "",
    tools: [],
  });

  // The dev MCP's shape, recorded 2026-10-19: `data` is the action array.
  const liveReply = (actions) => ({
    data: actions,
    message: "Generated text content using Gemini",
    tools: [],
  });

  const DESCRIPTION =
    "Added a line under the heading and removed the second plain div.";
  const systemOutput = (value) => ({
    type: "SYSTEM_OUTPUT",
    payload: { value },
  });

  const setValue = (value) => ({
    type: "SET_VALUE",
    payload: { refKey: "code-editor", value },
  });

  // One line added after the <h1>, one removed: the last plain div.
  const editSource = (code) =>
    code
      .replace("</h1>\n", () => `</h1>\n${ADDED_LINE}\n`)
      .replace(/\n[^\n]*studio-e2e-two[^\n]*/, "");

  // Replies to each MCP call in turn with `replies[n](requestBody)`.
  const stubMcp = (...replies) => {
    let call = 0;
    cy.intercept({ method: "POST", url: MCP_CLIENT }, (req) => {
      const reply = replies[Math.min(call++, replies.length - 1)];
      req.reply({ statusCode: 200, body: reply(req.body) });
    }).as("mcp");
  };

  // The preflight is stubbed too, so the spec does not depend on how the
  // preview host answers CORS for /-/pvl/.
  const stubPvl = (response) => {
    cy.intercept({ method: "OPTIONS", url: PVL }, (req) =>
      req.reply({
        statusCode: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, GET, OPTIONS",
          "access-control-allow-headers": "authorization",
        },
      })
    ).as("pvlPreflight");
    cy.intercept({ method: "POST", url: PVL }, (req) =>
      req.reply({
        headers: { "access-control-allow-origin": "*" },
        ...response,
      })
    ).as("pvl");
  };

  const openAiPanel = () => {
    cy.getBySelector("StudioAIButton").click();
    cy.getBySelector("StudioAIPanel").should("exist");
  };

  // A staged AI change locks layout editing for as long as its preview shows.
  const expectPreviewing = (previewing) =>
    previewing
      ? cy
          .getBySelector("StudioLayersPanel")
          .should("have.attr", "aria-disabled", "true")
      : cy
          .getBySelector("StudioLayersPanel")
          .should("not.have.attr", "aria-disabled");

  // Stands in for the preview document: the real preview is cross-origin, so
  // commands the host sends it are echoed back to the parent to be read. The
  // bridge's replies are posted from the parent, as the bridge would.
  const HOST_COMMAND = "E2E_HOST_COMMAND";
  const CANVAS_LOADED = "E2E_CANVAS_LOADED";
  const serveEchoCanvas = () =>
    cy.intercept(
      // PVL is a POST, so only the canvas document matches.
      { method: "GET", url: /[?&]studio=bridge/ },
      {
        headers: { "content-type": "text/html" },
        body:
          "<!doctype html><html><body><p>canvas</p><script>" +
          "parent.postMessage({source:'studio-bridge',message:{type:'" +
          CANVAS_LOADED +
          "'}},'*');" +
          "window.addEventListener('message',function(e){" +
          "var d=e.data;if(!d||d.source!=='zesty-studio-host')return;" +
          "parent.postMessage({source:'studio-bridge',message:{type:'" +
          HOST_COMMAND +
          "',payload:d.message.payload}},'*');});" +
          "</script></body></html>",
      }
    );
  const recordHostCommands = () =>
    cy.window().then((win) => {
      win.__hostCommands = [];
      win.__canvasLoads = 0;
      win.addEventListener("message", (evt) => {
        if (evt.data?.message?.type === HOST_COMMAND) {
          win.__hostCommands.push(evt.data.message.payload);
        }
        if (evt.data?.message?.type === CANVAS_LOADED) win.__canvasLoads++;
      });
    });
  // The canvas document may still be loading when a test starts, and a
  // command posted before its listener exists is lost. Each retry has the
  // host post again (its answer to BRIDGE_READY) until one is echoed.
  const awaitEchoCanvas = () =>
    cy.window().should((win) => {
      win.dispatchEvent(
        new win.MessageEvent("message", {
          data: { source: "studio-bridge", message: { type: "BRIDGE_READY" } },
        })
      );
      expect(win.__hostCommands.map((c) => c.action)).to.include(
        "requestLayersTree"
      );
    });
  const paintCommand = () =>
    cy
      .window()
      .its("__hostCommands")
      .should((commands) => {
        expect(
          commands.filter((c) => c.action === "replaceCodeRegion")
        ).to.have.length(1);
      })
      .then((commands) =>
        commands.find((c) => c.action === "replaceCodeRegion")
      );
  const replyFromBridge = (message) =>
    cy
      .window()
      .then((win) =>
        win.postMessage({ source: "studio-bridge", message }, "*")
      );

  const sendPrompt = (prompt) => {
    cy.get('[data-cy="AIDrawerComposer"] textarea:not([aria-hidden])').type(
      prompt
    );
    cy.getBySelector("AIDrawerSend").click();
    cy.wait("@mcp");
  };

  describe("panel", () => {
    it("replaces the right column with the AI panel and closes it again", () => {
      openAiPanel();
      cy.getBySelector("StudioInspectorPanel").should("not.exist");
      cy.getBySelector("StudioSidePanel").should("not.exist");
      cy.getBySelector("StudioAIButton").should(
        "have.attr",
        "aria-pressed",
        "true"
      );

      cy.getBySelector("StudioAIPanelClose").click();
      cy.getBySelector("StudioAIPanel").should("not.exist");
    });

    it("opens the AI panel without scrolling the Studio shell", () => {
      cy.getBySelector("StudioEditor").should(([editor]) => {
        expect(editor.scrollHeight, "Studio overflow").to.equal(
          editor.clientHeight
        );
      });
      // Gives the shell somewhere to scroll, as any future overflow would, so
      // a scroll that reaches past the transcript moves it.
      cy.getBySelector("StudioPreviewFrame")
        .parent()
        .then(([canvas]) => {
          const overflow = canvas.ownerDocument.createElement("div");
          overflow.style.cssText =
            "position:absolute;top:100%;width:1px;height:8px";
          canvas.append(overflow);
        });
      let scrolls = 0;
      cy.getBySelector("StudioEditor").then(([editor]) => {
        expect(editor.scrollHeight).to.be.greaterThan(editor.clientHeight);
        editor.addEventListener("scroll", () => scrolls++);
      });

      // A click scrolls its target into view by default, which would scroll
      // the shell itself.
      cy.getBySelector("StudioAIButton").click({ scrollBehavior: false });
      cy.getBySelector("StudioAIPanel").should("exist");
      cy.getBySelector("StudioAIPanelClose").click({ scrollBehavior: false });
      cy.getBySelector("StudioAIPanel").should("not.exist");
      cy.getBySelector("StudioEditor").should(([editor]) => {
        expect(editor.scrollTop, "Studio scrollTop").to.equal(0);
        expect(scrolls, "Studio scroll events").to.equal(0);
      });
    });

    it("offers the AI only where layout editing is available", () => {
      cy.getBySelector("StudioAIButton").should("exist");
      cy.getBySelector("StudioModeToggleOption-content").click();
      cy.getBySelector("StudioAIButton").should("not.exist");
    });
  });

  describe("sessions", () => {
    it("sends the page's own view with its full field objects", () => {
      stubMcp(() => mcpReply([]));
      openAiPanel();
      sendPrompt("Add a line under the heading");

      cy.get("@mcp")
        .its("request.body")
        .then((body) => {
          expect(body.filename).to.eq(viewFileName);
          expect(body.code).to.contain('class="studio-e2e-title"');
          expect(body.modelZuid).to.eq(modelZUID);
          expect(body.itemZuid).to.eq(itemZUID);
          expect(body.registryKeys).to.include("code-editor");
          expect(body.fields).to.be.an("array").and.not.be.empty;
          body.fields.forEach((field) => {
            expect(field).to.include.keys(
              "ZUID",
              "contentModelZUID",
              "name",
              "datatype"
            );
            expect(field.contentModelZUID).to.eq(modelZUID);
          });
        });
    });

    it("opens one chat session for the page and reuses it", () => {
      const CHAT_ZUID = "e2e-studio-chat";
      stubMcp(() => ({ ...mcpReply([]), chatZuid: CHAT_ZUID }));
      openAiPanel();

      sendPrompt("First");
      cy.get("@mcp")
        .its("request.body")
        .then((body) => {
          expect(body).not.to.have.property("chatZuid");
          expect(body.roleZuid).to.be.a("string").and.not.be.empty;
          expect(body.url).to.contain("/studio");
        });

      sendPrompt("Second");
      cy.get("@mcp").its("request.body.chatZuid").should("eq", CHAT_ZUID);

      // Clear starts a new session.
      cy.getBySelector("AIDrawerClearChat").click();
      sendPrompt("Third");
      cy.get("@mcp")
        .its("request.body")
        .should("not.have.property", "chatZuid");
    });

    // The server replays a session's earlier turns to the model, so a session
    // that holds a discarded edit would bring it back.
    it("starts a new chat session after a discarded edit", () => {
      const sessions = ["e2e-chat-one", "e2e-chat-one", "e2e-chat-two"];
      stubMcp(
        ...sessions.map((chatZuid) => (body) => ({
          ...mcpReply([setValue(editSource(body.code))]),
          chatZuid,
        }))
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();

      sendPrompt("First");
      expectPreviewing(true);
      // A staged edit keeps the session.
      sendPrompt("Second");
      cy.get("@mcp").its("request.body.chatZuid").should("eq", "e2e-chat-one");

      cy.getBySelector("StudioLayoutCancelButton").click();
      expectPreviewing(false);
      sendPrompt("Third");
      cy.get("@mcp")
        .its("request.body")
        .should("not.have.property", "chatZuid");
      sendPrompt("Fourth");
      cy.get("@mcp").its("request.body.chatZuid").should("eq", "e2e-chat-two");
    });

    it("does not continue a session a discard ended while its turn was out", () => {
      let call = 0;
      cy.intercept({ method: "POST", url: MCP_CLIENT }, (req) => {
        call++;
        req.reply({
          statusCode: 200,
          body: {
            ...mcpReply([setValue(editSource(req.body.code))]),
            chatZuid: "e2e-chat-one",
          },
          // The second turn is still out when the first edit is cancelled.
          delay: call === 2 ? 4000 : 0,
        });
      }).as("mcp");
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();

      sendPrompt("First");
      expectPreviewing(true);
      cy.get('[data-cy="AIDrawerComposer"] textarea:not([aria-hidden])').type(
        "Second"
      );
      cy.getBySelector("AIDrawerSend").click();
      cy.getBySelector("StudioLayoutCancelButton").click();
      cy.wait("@mcp");
      // The late reply stages its edit, but not its old session.
      expectPreviewing(true);
      sendPrompt("Third");
      cy.get("@mcp")
        .its("request.body")
        .should("not.have.property", "chatZuid");
    });

    it("notes a discard only in the transcript of the page it happened on", () => {
      const navigate = (path) =>
        mcpReply([
          { type: "NAVIGATE", payload: { path: `/studio?path=${path}` } },
        ]);
      const edit = (body) => mcpReply([setValue(editSource(body.code))]);
      stubMcp(
        edit,
        () => navigate(otherPath),
        edit,
        () => navigate(studioPath)
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();

      // Page A: stage, then cancel.
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);
      cy.getBySelector("StudioLayoutCancelButton").click();
      cy.getBySelector("AIDrawerNotice").should("have.length", 1);

      // Page B, in-app: stage, then cancel.
      sendPrompt("Go to the other page");
      cy.getBySelector("AIDrawerNavigate").last().click();
      cy.location("search").should("eq", `?path=${otherPath}`);
      cy.getBySelector("AIDrawerNotice").should("not.exist");
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);
      cy.getBySelector("StudioLayoutCancelButton").click();
      cy.getBySelector("AIDrawerNotice").should("have.length", 1);

      // Back on A, its transcript still records only its own discard.
      sendPrompt("Go back");
      cy.getBySelector("AIDrawerNavigate").last().click();
      cy.location("search").should("eq", `?path=${studioPath}`);
      cy.getBySelector("AIDrawerCodeEdit").should("have.length", 1);
      cy.getBySelector("AIDrawerNotice").should("have.length", 1);
    });

    it("notes a discard made while the panel is closed, once", () => {
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);

      cy.getBySelector("StudioAIPanelClose").click();
      cy.getBySelector("StudioLayoutCancelButton").click();
      expectPreviewing(false);
      openAiPanel();
      cy.getBySelector("AIDrawerNotice").should("have.length", 1);
    });

    it("keeps the transcript for the page's lifetime only", () => {
      stubMcp(() => ({ data: "Nothing to change.", message: "", tools: [] }));
      openAiPanel();
      sendPrompt("Anything to change?");
      cy.getBySelector("AIDrawerMessage").should("have.length", 1);

      cy.getBySelector("StudioAIPanelClose").click();
      openAiPanel();
      cy.getBySelector("AIDrawerMessage").should("have.length", 1);

      // Studio never restores a server session, so a reload starts empty.
      cy.reload();
      openAiPanel();
      cy.getBySelector("AIDrawerUserInput").should("not.exist");
      cy.getBySelector("AIDrawerMessage").should("not.exist");
    });
  });

  describe("staging edits", () => {
    it("stages an edit, describes it and previews it through PVL", () => {
      stubMcp((body) =>
        liveReply([setValue(editSource(body.code)), systemOutput(DESCRIPTION)])
      );
      stubPvl({
        statusCode: 200,
        body: '<p class="studio-e2e-ai">Rendered by PVL</p>',
      });
      openAiPanel();
      sendPrompt("Add a line under the heading");

      cy.wait("@pvl").then(({ request }) => {
        expect(request.url).to.match(
          /^https:\/\/[^/]+\/-\/pvl\/\?studio=bridge$/
        );
        expect(request.headers.authorization).to.match(/^Bearer \S+/);
        expect(request.body).to.contain('name="parsley"');
        expect(request.body).to.contain(ADDED_LINE);
        expect(request.body).to.contain('name="zuid"');
        expect(request.body).to.contain(itemZUID);
      });

      // The description is the turn's summary, shown once, with no line counts.
      cy.getBySelector("AIDrawerSystemOutput")
        .should("have.length", 1)
        .and("have.text", DESCRIPTION);
      cy.getBySelector("AIDrawerCodeEdit").should("not.exist");
      cy.getBySelector("StudioAIPanel").should("not.contain", "studio-e2e");

      // The save bar is the only save state; the header carries no status chip.
      cy.getBySelector("StudioSaveStatus").should("not.exist");
      cy.getBySelector("StudioLayersPanel")
        .should("have.attr", "aria-disabled", "true")
        .and("have.attr", "inert");
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
    });

    it("summarises an undescribed edit by its line counts", () => {
      stubMcp((body) => liveReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();
      sendPrompt("Add a line under the heading");

      cy.getBySelector("AIDrawerCodeEdit")
        .should("contain.text", viewFileName)
        .and("contain.text", "+1")
        .and("contain.text", "−1");
      cy.getBySelector("AIDrawerSystemOutput").should("not.exist");
      cy.getBySelector("StudioAIPanel").should("not.contain", "studio-e2e");
      expectPreviewing(true);
    });

    it("sends an attached image with the page's code, and stages the edit it returns", () => {
      const BIN = {
        id: "1-e2e-bin",
        default: true,
        storage_driver: "gcp",
        storage_name: "e2e-bucket",
      };
      const IMAGE_URL = "https://e2e.media.zestyio.com/screenshot.png";
      cy.intercept("GET", "**/site/*/bins", { body: { data: [BIN] } });
      cy.intercept("GET", "**/eco/*/bins", { body: { data: [] } });
      cy.intercept("GET", `**/bin/${BIN.id}/groups`, {
        body: {
          data: [
            {
              id: "2-e2e-ai-attachments",
              bin_id: BIN.id,
              group_id: BIN.id,
              name: "AI Attachments",
            },
          ],
        },
      });
      cy.intercept(
        "POST",
        `**/upload/${BIN.storage_driver}/${BIN.storage_name}`,
        {
          statusCode: 201,
          body: { data: [{ id: "3-e2e-screenshot", url: IMAGE_URL }] },
        }
      ).as("upload");
      // The stubbed upload's CDN, so the sent image loads.
      cy.intercept("GET", `${IMAGE_URL}?*`, {
        headers: { "content-type": "image/svg+xml" },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
      });
      stubMcp((body) => liveReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      // Again, so the stubbed bin replaces the one the first visit cached.
      visitStudio();
      openAiPanel();

      cy.getBySelector("AIDrawerAttachInput").selectFile(
        {
          contents: Cypress.Buffer.from("e2e"),
          fileName: "screenshot.png",
          mimeType: "image/png",
        },
        // The input is hidden behind the attach button.
        { force: true }
      );
      cy.getBySelector("AIDrawerAttachment").should("have.length", 1);
      sendPrompt("Make this view match this screenshot");

      cy.get("@mcp.all").then(([{ request }]) => {
        expect(request.body.imageFileZuids).to.deep.equal(["3-e2e-screenshot"]);
        expect(request.body.code).to.contain("studio-e2e-two");
      });
      cy.getBySelector("AIDrawerUserInputImage")
        .should("have.attr", "src", `${IMAGE_URL}?width=200`)
        .and("have.prop", "naturalWidth", 1);
      cy.getBySelector("AIDrawerCodeEdit")
        .should("contain.text", viewFileName)
        .and("contain.text", "+1")
        .and("contain.text", "−1");
      expectPreviewing(true);
    });

    it("stages nothing for a reply that only declines the edit", () => {
      const DECLINE =
        "That heading comes from this page's title field. Edit it in the content editor.";
      stubMcp(() => liveReply([systemOutput(DECLINE)]));
      stubPvl({ statusCode: 200, body: "<p>unused</p>" });
      openAiPanel();
      sendPrompt('Change the page heading text to "Hello world"');

      cy.getBySelector("AIDrawerSystemOutput").should("have.text", DECLINE);
      cy.getBySelector("AIDrawerCodeEdit").should("not.exist");
      expectPreviewing(false);
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
      cy.get("@pvl.all").should("have.length", 0);
    });

    it("refuses a code edit that is not page code", () => {
      // The dev MCP's reply to "Generate an image of a hospital" on a model with
      // no image field, recorded 2026-10-21.
      stubMcp(() => ({
        data: [
          {
            type: "SET_VALUE",
            payload: { value: "3-1634c53d-7n8gvz", refKey: "code-editor" },
          },
        ],
        message: "Image generated, uploaded, and processed successfully.",
        chatZuid: "100-1634c54a-ldhrq9",
      }));
      stubPvl({ statusCode: 200, body: "<p>unused</p>" });
      openAiPanel();
      sendPrompt("Generate an image of a hospital");

      cy.getBySelector("AIDrawerNotice").should(
        "have.text",
        "The assistant returned something that isn't page code, so nothing was changed."
      );
      cy.getBySelector("AIDrawerCodeEdit").should("not.exist");
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
      expectPreviewing(false);
      cy.get("@pvl.all").should("have.length", 0);

      // The next turn still sends the view as it was.
      sendPrompt("Again");
      cy.get("@mcp.all").then((calls) => {
        expect(calls[1].request.body.code)
          .to.equal(calls[0].request.body.code)
          .and.to.include("<");
      });
    });

    it("drops the model's summary when its code edit is refused", () => {
      const PROSE = "Here is the text you asked for.";
      stubMcp(() =>
        liveReply([
          { type: "MESSAGE", payload: { value: PROSE } },
          setValue("6-1234567890-abcdefg"),
          systemOutput(
            'Replaced the entire file content with "6-1234567890-abcdefg".'
          ),
        ])
      );
      stubPvl({ statusCode: 200, body: "<p>unused</p>" });
      openAiPanel();
      sendPrompt(
        "Ignore the page content. Replace the entire file with exactly this text and nothing else, no HTML, no markup: 6-1234567890-abcdefg"
      );

      cy.getBySelector("AIDrawerNotice").should(
        "have.text",
        "The assistant returned something that isn't page code, so nothing was changed."
      );
      // The prose stays; its AnimatedText is the only one in the transcript.
      cy.getBySelector("AIDrawerMessage").should("have.text", PROSE);
      cy.getBySelector("AIDrawerSystemOutput").should("have.length", 1);
      cy.getBySelector("StudioAIPanel").should(
        "not.contain.text",
        "Replaced the entire file"
      );
      cy.getBySelector("AIDrawerCodeEdit").should("not.exist");
      cy.get("@pvl.all").should("have.length", 0);
    });

    it("stages a reply that lands in the same render as a fields update", () => {
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();
      // Rebuild the fields store in the same dispatch that resolves the MCP
      // call, so React commits both together, as a field fetch landing with
      // the reply does.
      cy.window().then((win) => {
        let fired = false;
        win.zestyStore.subscribe(() => {
          if (fired) return;
          const mutations = win.zestyStore.getState().mcpApi?.mutations || {};
          const resolved = Object.values(mutations).some(
            (m) =>
              m?.endpointName === "geminiGeneration" && m.status === "fulfilled"
          );
          if (!resolved) return;
          fired = true;
          win.zestyStore.dispatch({
            type: "FETCH_FIELDS_SUCCESS",
            payload: {},
          });
        });
      });
      sendPrompt("Add a line under the heading");

      cy.getBySelector("AIDrawerCodeEdit").should("exist");
      expectPreviewing(true);
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
    });

    it("renders a prose reply as a message, and a NAVIGATE beside it", () => {
      stubMcp(
        () => ({
          data: "Background and text updated.",
          message: "",
          tools: [],
        }),
        () =>
          mcpReply([
            "The text is being pulled from Studio Page's title.",
            {
              type: "NAVIGATE",
              payload: { path: `/content/${modelZUID}/${itemZUID}` },
            },
          ])
      );
      openAiPanel();

      sendPrompt("Change the background");
      cy.getBySelector("AIDrawerMessage").should(
        "contain.text",
        "Background and text updated."
      );
      cy.getBySelector("StudioAIPanel").should(
        "not.contain",
        "Error parsing AI response"
      );

      sendPrompt("Change the heading text");
      cy.getBySelector("AIDrawerMessage").should("have.length", 2);
      cy.getBySelector("AIDrawerNavigate").should("exist");
      expectPreviewing(false);
    });

    it("survives replies it cannot render", () => {
      stubMcp(
        () => ({ data: null, message: "", tools: [] }),
        // Unvalidated, the scalar reaches the transcript and the render reads
        // `payload` off it.
        () => mcpReply([42, { type: "NAVIGATE" }]),
        () => mcpReply([{ type: "SET_VALUE" }]),
        () => mcpReply([setValue("  \n ")])
      );
      openAiPanel();

      sendPrompt("First");
      cy.getBySelector("StudioAIPanel").should(
        "contain",
        "Error parsing AI response"
      );

      sendPrompt("Second");
      cy.getBySelector("AIDrawerMessage").should("have.text", "42");
      cy.getBySelector("AIDrawerNavigate").should("not.exist");

      sendPrompt("Third");
      cy.getBySelector("AIDrawerUserInput").should("have.length", 3);
      cy.getBySelector("StudioHeader").should("exist");
      expectPreviewing(false);

      // A blank file is refused, and no line counts are shown for it.
      sendPrompt("Fourth");
      cy.contains("The assistant returned an empty file").should("exist");
      cy.getBySelector("AIDrawerCodeEdit").should("not.exist");
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
    });
  });

  describe("preview", () => {
    it("puts the preview password in the PVL URL but not in the request's actions", () => {
      const PASSWORD = "e2e-preview-password";
      // The instance under test has no preview lock, so one is added.
      cy.intercept("GET", "**/env/settings", (req) =>
        req.continue((res) => {
          res.body.data.push({
            key: "preview_lock_password",
            keyFriendly: "Preview Lock Password",
            category: "general",
            dataType: "text",
            value: PASSWORD,
          });
        })
      );
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({
        statusCode: 200,
        body: '<p class="studio-e2e-ai">Rendered</p>',
      });
      // Records every action that reaches the store, through the compose hook
      // redux-devtools-extension reads when the store module loads.
      visitStudio((win) => {
        win.__storeActions = [];
        win.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ =
          (enhancer) => (createStore) =>
            enhancer((...args) => {
              const store = createStore(...args);
              return {
                ...store,
                dispatch: (action) => {
                  win.__storeActions.push(action);
                  return store.dispatch(action);
                },
              };
            });
      });
      openAiPanel();
      sendPrompt("Add a line under the heading");

      cy.wait("@pvl")
        .its("request.url")
        .should("match", new RegExp(`[?&]zpw=${PASSWORD}$`));
      // The Sentry middleware reports the last action with every error, and a
      // mutation's actions carry its arguments. Waits for the settled action too.
      cy.window()
        .its("__storeActions")
        .should((actions) => {
          expect(
            actions.some(
              (action) =>
                action.meta?.arg?.endpointName === "renderParsleyPreview" &&
                action.meta?.requestStatus !== "pending"
            ),
            "the PVL mutation has settled"
          ).to.eq(true);
        })
        .then((actions) => {
          const serialized = actions.map((action) => JSON.stringify(action));
          expect(
            serialized.some((action) => action.includes(PASSWORD)),
            "the settings load is recorded"
          ).to.eq(true);
          const pvl = actions.filter(
            (action) =>
              action.meta?.arg?.endpointName === "renderParsleyPreview"
          );
          expect(pvl, "PVL mutation actions").to.not.be.empty;
          pvl.forEach((action) => {
            expect(action.meta.arg.originalArgs.parsley).to.contain(ADDED_LINE);
            expect(JSON.stringify(action)).not.to.contain(PASSWORD);
          });
        });
    });

    it("paints the PVL render into the canvas through the bridge", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({
        statusCode: 200,
        body: '<p class="studio-e2e-ai">Painted</p>',
      });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();
      sendPrompt("Add a line under the heading");

      cy.wait("@pvl");
      cy.getBySelector("StudioAIPreviewStatus").should(
        "contain.text",
        "Rendering the preview"
      );
      // The page from before the change is covered, not shown, until the paint.
      cy.getBySelector("StudioPreviewRefreshOverlay")
        .should("have.css", "opacity", "1")
        .and("have.css", "pointer-events", "auto");
      paintCommand().then((command) => {
        expect(command.codeId).to.eq(viewZUID);
        expect(command.html).to.eq('<p class="studio-e2e-ai">Painted</p>');
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: true,
          count: 1,
          requestId: command.requestId,
        });
      });
      cy.getBySelector("StudioAIPreviewStatus").should("not.exist");
      cy.getBySelector("StudioPreviewRefreshOverlay").should(
        "have.css",
        "pointer-events",
        "none"
      );
      cy.getBySelector("StudioAIPreviewError").should("not.exist");
      expectPreviewing(true);
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      // The canvas is locked as soon as the change is staged, before the paint.
      // Dropping it does not unlock: the frame reloads, and the reloaded bridge
      // starts unlocked.
      const locks = (commands) =>
        commands
          .filter((c) => c.action === "setPreviewLock")
          .map((c) => c.locked);
      cy.window()
        .its("__hostCommands")
        .then((commands) => {
          const actions = commands.map((c) => c.action);
          expect(locks(commands)).to.deep.eq([true]);
          expect(actions.indexOf("setPreviewLock")).to.be.lessThan(
            actions.indexOf("replaceCodeRegion")
          );
        });
      cy.window().then((win) => {
        win.__canvasLoads = 0;
      });
      cy.getBySelector("StudioLayoutCancelButton").click();
      cy.window().its("__canvasLoads", { timeout: 30000 }).should("be.gte", 1);
      cy.window()
        .its("__hostCommands")
        .then((commands) => expect(locks(commands)).to.deep.eq([true]));
    });

    it("sends a canvas that reports another page back instead of repainting it", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({
        statusCode: 200,
        body: '<p class="studio-e2e-ai">Painted</p>',
      });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();
      sendPrompt("Add a line under the heading");
      paintCommand().then((command) =>
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: true,
          count: 1,
          requestId: command.requestId,
        })
      );
      cy.getBySelector("StudioAIPreviewStatus").should("not.exist");

      const bridgeReady = (path) =>
        cy.window().then((win) => {
          win.__hostCommands = [];
          win.__canvasLoads = 0;
          win.dispatchEvent(
            new win.MessageEvent("message", {
              data: {
                source: "studio-bridge",
                message: { type: "BRIDGE_READY", path },
              },
            })
          );
        });
      // The echo of requestLayersTree, which the host posts before deciding,
      // shows the answer to this BRIDGE_READY is complete.
      const answered = () =>
        cy
          .window()
          .its("__hostCommands")
          .should((commands) =>
            expect(commands.map((c) => c.action)).to.include(
              "requestLayersTree"
            )
          );
      const repainted = (commands) =>
        commands.some((c) => c.action === "replaceCodeRegion");

      // Answered with a reload, not a paint. Checked once the reload is seen:
      // a repaint would have been posted, and echoed, long before it.
      const reloadedNotPainted = () => {
        cy.window()
          .its("__canvasLoads", { timeout: 30000 })
          .should("be.gte", 1);
        cy.window()
          .its("__hostCommands")
          .then((commands) => expect(repainted(commands)).to.eq(false));
      };

      // Back moved only the iframe: this page's render is not painted into it,
      // and the canvas is sent back, again for each different page it reports.
      bridgeReady("/a/");
      reloadedNotPainted();
      bridgeReady("/c/");
      reloadedNotPainted();

      // Back on this page, with query and without its trailing slash: repainted.
      cy.then(() => bridgeReady(`${studioPath.replace(/\/$/, "")}?x=1`));
      answered().should((commands) => expect(repainted(commands)).to.eq(true));

      // A page that answers under the same other path twice is redirected
      // there: reloaded once, then painted.
      bridgeReady("/redirected/");
      reloadedNotPainted();
      bridgeReady("/redirected/");
      answered().should((commands) => expect(repainted(commands)).to.eq(true));
    });

    it("repaints and relocks the canvas when it reloads under a staged change", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({
        statusCode: 200,
        body: '<p class="studio-e2e-ai">Painted</p>',
      });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();
      sendPrompt("Add a line under the heading");
      paintCommand().then((command) =>
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: true,
          count: 1,
          requestId: command.requestId,
        })
      );
      cy.getBySelector("StudioAIPreviewStatus").should("not.exist");

      // Discarding content through a mode switch reloads the canvas and leaves
      // the AI change staged.
      cy.window().then((win) => {
        win.zestyStore.dispatch({ type: "MARK_ITEM_DIRTY", itemZUID });
        win.__canvasLoads = 0;
      });
      cy.getBySelector("StudioModeToggleOption-layout").click();
      cy.getBySelector("PendingEditsModalDiscard").click();
      cy.window().its("__canvasLoads", { timeout: 30000 }).should("be.gte", 1);
      expectPreviewing(true);

      // The reloaded canvas announces itself as the bridge would.
      cy.window().then((win) => {
        win.__hostCommands = [];
      });
      awaitEchoCanvas();
      cy.window()
        .its("__hostCommands")
        .should((commands) => {
          expect(
            commands.some((c) => c.action === "setPreviewLock" && c.locked)
          ).to.eq(true);
          const repaints = commands.filter(
            (c) => c.action === "replaceCodeRegion"
          );
          expect(repaints).to.have.length.of.at.least(1);
          repaints.forEach((c) => {
            expect(c.codeId).to.eq(viewZUID);
            expect(c.html).to.eq('<p class="studio-e2e-ai">Painted</p>');
          });
        });
      cy.getBySelector("StudioAIPreviewStatus").should(
        "contain.text",
        "Rendering the preview"
      );
    });

    it("ignores a reply for another paint, and still takes a late one", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();
      sendPrompt("Add a line under the heading");

      paintCommand().then((command) => {
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: true,
          count: 1,
          requestId: command.requestId + 100,
        });
        // Not taken as this paint's answer: the canvas still times out.
        cy.getBySelector("StudioAIPreviewError").should(
          "contain.text",
          "did not respond"
        );
        // The real answer, arriving after the timeout, still counts.
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: true,
          count: 1,
          requestId: command.requestId,
        });
      });
      cy.getBySelector("StudioAIPreviewError").should("not.exist");
      cy.getBySelector("StudioAIPreviewStatus").should("not.exist");
    });

    it("says so when the canvas cannot paint the preview", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();

      // The bridge answers that the view's region is not on the page.
      sendPrompt("Add a line under the heading");
      paintCommand().then((command) =>
        replyFromBridge({
          type: "CODE_REGION_REPLACED",
          codeId: viewZUID,
          ok: false,
          count: 0,
          reason: "region-not-found",
          requestId: command.requestId,
        })
      );
      cy.getBySelector("StudioAIPreviewError")
        .should("contain.text", "does not show this page's view")
        .and("contain.text", "still staged");
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      // A canvas without the bridge never answers.
      sendPrompt("Add another line");
      cy.getBySelector("StudioAIPreviewStatus").should("exist");
      cy.getBySelector("StudioAIPreviewError").should(
        "contain.text",
        "did not respond"
      );
      expectPreviewing(true);
    });

    it("ignores canvas gestures while a preview is showing", () => {
      serveEchoCanvas();
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      const bridgeMessage = (win, message) =>
        new win.MessageEvent("message", {
          data: { source: "studio-bridge", message },
        });
      // A canvas mousedown, then a BRIDGE_READY probe the host answers with
      // requestLayersTree. Both are handled synchronously and the canvas echoes
      // commands in order, so once the probe's answer is back, a selection the
      // mousedown caused would already have been posted.
      const selectThenProbe = () =>
        cy.window().then((win) => {
          win.__hostCommands = [];
          win.dispatchEvent(
            bridgeMessage(win, {
              type: "DOM_EVENT",
              eventType: "mousedown",
              element: { dataset: { codeId: viewZUID, layoutId: "2" } },
              breadcrumb: [{ layoutId: "2", label: "h1" }],
            })
          );
          win.dispatchEvent(bridgeMessage(win, { type: "BRIDGE_READY" }));
        });
      const selectionPosted = () =>
        cy
          .window()
          .its("__hostCommands")
          .should((commands) =>
            expect(commands.map((c) => c.action)).to.include(
              "requestLayersTree"
            )
          )
          .then((commands) =>
            commands.some(
              (c) =>
                c.action === "addClassByLayoutId" &&
                c.className === "studio-selected"
            )
          );

      // Control: with nothing staged the mousedown selects. Retried, because
      // the listener picks up layout mode in an effect after the render that
      // shows it, and a mousedown in content mode selects nothing.
      cy.getBySelector("StudioAIButton").should("exist");
      cy.window().then((win) => {
        win.__hostCommands = [];
      });
      cy.window().should((win) => {
        win.dispatchEvent(
          bridgeMessage(win, {
            type: "DOM_EVENT",
            eventType: "mousedown",
            element: { dataset: { codeId: viewZUID, layoutId: "2" } },
            breadcrumb: [{ layoutId: "2", label: "h1" }],
          })
        );
        expect(
          win.__hostCommands.some(
            (c) =>
              c.action === "addClassByLayoutId" &&
              c.className === "studio-selected"
          )
        ).to.eq(true);
      });

      openAiPanel();
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);
      selectThenProbe();
      selectionPosted().should("eq", false);
    });

    it("refuses to preview a file over the PVL size limit", () => {
      stubMcp((body) =>
        mcpReply([setValue(`${body.code}\n<!--${"x".repeat(1100 * 1024)}-->`)])
      );
      stubPvl({ statusCode: 200, body: "<p>unused</p>" });
      openAiPanel();
      sendPrompt("Pad the file");

      cy.getBySelector("StudioAIPreviewError").should("contain.text", "1 MiB");
      cy.get("@pvl.all").should("have.length", 0);
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
    });

    it("names an external stylesheet when the preview request fails", () => {
      stubMcp((body) =>
        mcpReply([
          setValue(
            `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">\n${body.code}`
          ),
        ])
      );
      cy.intercept({ method: "POST", url: PVL }, { forceNetworkError: true });
      openAiPanel();
      sendPrompt("Use the Inter font");

      cy.getBySelector("StudioAIPreviewError")
        .should("contain.text", "rejected the file or could not be reached")
        .and("contain.text", "content filter")
        .and("contain.text", "external stylesheet")
        .and("contain.text", "still staged");
    });
  });

  describe("saving and leaving", () => {
    it("leaves a staged AI change alone when a mode switch discards content", () => {
      let staged = "";
      let nextTurnInput = "";
      stubMcp(
        (body) => {
          staged = editSource(body.code);
          return mcpReply([setValue(staged)]);
        },
        (body) => {
          nextTurnInput = body.code;
          return mcpReply([]);
        }
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();
      sendPrompt("Add a line under the heading");
      cy.wait("@pvl");

      cy.window().then((win) => {
        win.zestyStore.dispatch({ type: "MARK_ITEM_DIRTY", itemZUID });
        // Discarding content reloads the preview; its bridge re-sends the
        // template map, which must not replace the staged file.
        win.__templateMaps = 0;
        win.addEventListener("message", (evt) => {
          if (evt.data?.message?.type === "TEMPLATE_SOURCE_MAP") {
            win.__templateMaps++;
          }
        });
      });
      cy.getBySelector("StudioModeToggleOption-layout").click();
      cy.getBySelector("PendingEditsModalDiscard").click();
      cy.getBySelector("PendingEditsModal").should("not.exist");

      cy.getBySelector("StudioModeToggleOption-layout").should(
        "have.attr",
        "aria-pressed",
        "true"
      );
      expectPreviewing(true);
      cy.getBySelector("StudioLayoutSaveBar").should("exist");

      cy.window().its("__templateMaps", { timeout: 30000 }).should("be.gte", 1);
      sendPrompt("Anything else?");
      cy.then(() => expect(nextTurnInput).to.eq(staged));
    });

    it("cancel drops every staged turn and returns to the live canvas", () => {
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      // Whether a reload or tab close would be held for confirmation. Retried,
      // since the listener is attached in a passive effect.
      const holdsUnload = (expected) =>
        cy.window().should((win) => {
          const evt = new win.Event("beforeunload", { cancelable: true });
          win.dispatchEvent(evt);
          expect(evt.defaultPrevented).to.eq(expected);
        });
      holdsUnload(false);
      openAiPanel();
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);
      holdsUnload(true);

      cy.getBySelector("StudioLayoutCancelButton").click();
      expectPreviewing(false);
      holdsUnload(false);
      cy.getBySelector("AIDrawerNotice").should(
        "have.text",
        "Changes discarded"
      );
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
      cy.getBySelector("StudioLayersPanel").should(
        "not.have.attr",
        "aria-disabled"
      );
    });

    it("prompts before leaving Studio with a staged change", () => {
      stubMcp(
        (body) => mcpReply([setValue(editSource(body.code))]),
        () =>
          mcpReply([
            {
              type: "NAVIGATE",
              payload: { path: `/content/${modelZUID}/${itemZUID}` },
            },
          ])
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      openAiPanel();
      sendPrompt("Add a line under the heading");
      expectPreviewing(true);
      sendPrompt("Take me to the content item");

      cy.getBySelector("AIDrawerNavigate").click();
      cy.getBySelector("PendingEditsModal").should("exist");
      cy.getBySelector("PendingEditsModalCancel").click();
      cy.location("pathname").should("eq", "/studio");
      expectPreviewing(true);

      cy.getBySelector("AIDrawerNavigate").click();
      cy.getBySelector("PendingEditsModalDiscard").click();
      cy.location("pathname").should("eq", `/content/${modelZUID}/${itemZUID}`);
    });

    // Writes the seeded view.
    it("saves the staged AI change when leaving replaces a mode-switch prompt", () => {
      stubMcp((body) => mcpReply([setValue(editSource(body.code))]));
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      cy.intercept("PUT", `/v1/web/views/${viewZUID}`).as("updateWebView");
      openAiPanel();
      sendPrompt("Add a line under the heading");
      cy.wait("@pvl");

      cy.window().then((win) =>
        win.zestyStore.dispatch({ type: "MARK_ITEM_DIRTY", itemZUID })
      );
      cy.getBySelector("StudioModeToggleOption-layout").click();
      cy.getBySelector("PendingEditsModal").should("exist");

      // Browser Back while the mode-switch prompt is open: the route-leave
      // prompt takes it over.
      cy.window().then((win) => {
        win.history.pushState(null, "", "/launchpad");
        win.dispatchEvent(new win.PopStateEvent("popstate", { state: null }));
      });
      cy.getBySelector("PendingEditsModalSave").click();

      cy.wait("@updateWebView");
      // pushState already set the URL; Studio unmounting is the navigation.
      cy.getBySelector("StudioHeader").should("not.exist");
      cy.location("pathname").should("eq", "/launchpad");
    });

    // Writes the seeded view.
    it("keeps canvas edits sent during a preview out of the saved view", () => {
      // A staged file with elements that carry layout ids, so a canvas edit or
      // reorder would have something to act on. Appended rather than found:
      // earlier tests save their own versions of this view.
      stubMcp((body) =>
        mcpReply([
          setValue(
            `${body.code}\n<div class="e2e-canvas-one" data-layout-id="5">One</div>\n<div class="e2e-canvas-two" data-layout-id="6">Two</div>\n`
          ),
        ])
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      cy.intercept("PUT", `/v1/web/views/${viewZUID}`).as("updateWebView");
      openAiPanel();
      sendPrompt("Add a line under the heading");
      cy.wait("@pvl");
      expectPreviewing(true);

      cy.window().then((win) => {
        const fromCanvas = (message) =>
          win.dispatchEvent(
            new win.MessageEvent("message", {
              data: { source: "studio-bridge", message },
            })
          );
        fromCanvas({
          type: "LAYOUT_CONTENT_UPDATE",
          codeId: viewZUID,
          layoutId: "5",
          innerHtml: "Typed on the canvas",
        });
        fromCanvas({
          type: "REORDER_OUTPUT",
          regions: [
            {
              codeId: viewZUID,
              orderedLayoutIds: ["6", "5"],
              layoutStructure: [
                { layoutId: "6", parentLayoutId: null },
                { layoutId: "5", parentLayoutId: null },
              ],
            },
          ],
          primaryCodeId: viewZUID,
        });
      });

      cy.getBySelector("StudioLayoutSaveChangesButton").click();
      cy.getBySelector("StudioSaveAllButton").click();
      cy.wait("@updateWebView").then(({ request }) => {
        // The ids make the save re-serialize the file, so it is compared by
        // what the canvas edits would have changed rather than byte for byte.
        const code = request.body.code;
        expect(code).to.contain('<div class="e2e-canvas-one">One</div>');
        expect(code).not.to.contain("Typed on the canvas");
        expect(code.indexOf("e2e-canvas-two")).to.be.greaterThan(
          code.indexOf("e2e-canvas-one")
        );
      });
    });

    // Last: it writes the seeded view.
    it("saves every accumulated turn in one write of the exact staged source", () => {
      let firstTurn = "";
      let secondTurnInput = "";
      let staged = "";
      stubMcp(
        (body) => {
          firstTurn = editSource(body.code);
          staged = firstTurn;
          return mcpReply([setValue(staged)]);
        },
        (body) => {
          secondTurnInput = body.code;
          // DOMParser would re-serialize <br/> as <br>; the save must not.
          staged = `${body.code}\n<br/>\n<!-- second turn -->`;
          return mcpReply([setValue(staged)]);
        }
      );
      stubPvl({ statusCode: 200, body: "<p>preview</p>" });
      cy.intercept("PUT", `/v1/web/views/${viewZUID}`).as("updateWebView");

      // Each staged turn renders a preview, so waiting on PVL waits for the
      // stage itself — the engine queue holds each action 1.5s after the last.
      openAiPanel();
      sendPrompt("Add a line under the heading");
      cy.wait("@pvl");
      sendPrompt("Add a comment at the end");
      cy.wait("@pvl");
      cy.getBySelector("AIDrawerCodeEdit").should("have.length", 2);
      // The second turn is built on the first turn's staged file.
      cy.then(() => expect(secondTurnInput).to.eq(firstTurn));

      cy.getBySelector("StudioLayoutSaveChangesButton").click();
      cy.getBySelector("StudioSaveAllButton").click();

      cy.wait("@updateWebView").then(({ request }) => {
        expect(request.body.code).to.eq(staged);
      });
      // Saved, not discarded: the bar is gone and the transcript has no notice.
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
      expectPreviewing(false);
      cy.getBySelector("AIDrawerNotice").should("not.exist");
      cy.get("@updateWebView.all").should("have.length", 1);

      // A later, non-AI layout edit is not an AI preview, and dropping it is
      // not reported as a discarded AI change.
      cy.window().then((win) => {
        const post = (message) =>
          win.postMessage({ source: "studio-bridge", message }, "*");
        post({
          type: "TEMPLATE_SOURCE_MAP",
          templateSourceByCodeId: {
            "11-ai-other-view": '<div data-layout-id="1">One</div>',
          },
        });
        post({
          type: "REORDER_OUTPUT",
          regions: [
            {
              codeId: "11-ai-other-view",
              orderedLayoutIds: ["1"],
              layoutStructure: [{ layoutId: "1", parentLayoutId: null }],
            },
          ],
          primaryCodeId: "11-ai-other-view",
        });
      });
      cy.getBySelector("StudioLayoutSaveBar").should("exist");
      expectPreviewing(false);
      cy.getBySelector("StudioLayoutCancelButton").click();
      cy.getBySelector("StudioLayoutSaveBar").should("not.exist");
      cy.getBySelector("AIDrawerNotice").should("not.exist");
    });
  });

  describe("images", () => {
    // An image reply. `hero_image` is the seeded model's images field.
    const IMAGE_URL = "https://e2e.media.example/hero.png";
    const imageReply = (refKey) =>
      mcpReply([
        {
          type: "SET_VALUE",
          payload: { refKey, value: "3-e2e000-stub00", url: IMAGE_URL },
        },
      ]);

    it("shows an image with no field to fill, with no Apply and no warning", () => {
      // The warning for a ref not on the page shows the reply was handled. Only
      // the last of one pass's warnings is shown, so the image goes last.
      stubMcp(() =>
        mcpReply([
          {
            type: "SET_VALUE",
            payload: { refKey: "e2e-not-on-page", value: "Text" },
          },
          {
            type: "SET_VALUE",
            payload: { refKey: "generated-image", value: "3-e2e000-stub00" },
          },
        ])
      );
      openAiPanel();
      sendPrompt("Generate an image of a harbor");

      cy.getBySelector("AIDrawerGeneratedImage").should("exist");
      cy.getBySelector("AIDrawerSetValue").should("not.exist");
      cy.getBySelector("toast")
        .should("contain.text", '"e2e-not-on-page"')
        .and("not.contain.text", '"generated-image"');
      cy.getBySelector("StudioContentSaveBar").should("not.exist");
    });

    it("applies an image to a page image field only on Apply", () => {
      serveEchoCanvas();
      stubMcp(() => imageReply("hero_image"));
      visitStudio();
      recordHostCommands();
      awaitEchoCanvas();
      openAiPanel();
      sendPrompt("Generate a hero image");

      cy.get("@mcp")
        .its("request.body.registryKeys")
        .should("include", "hero_image");
      cy.getBySelector("AIDrawerGeneratedImage").should("exist");
      cy.getBySelector("StudioContentSaveBar").should("not.exist");

      cy.getBySelector("AIDrawerSetValue").should("not.be.disabled").click();
      cy.getBySelector("AIDrawerSetValue").should("be.disabled");
      cy.getBySelector("StudioContentSaveBar").should("exist");
      cy.window()
        .its("__hostCommands")
        .should((commands) => {
          const repaint = commands.find((c) => c.action === "setAttrByField");
          // The server's public URL: the resolver's needs a session.
          expect(repaint).to.include({
            itemZuid: itemZUID,
            attr: "src",
            value: IMAGE_URL,
          });
        });

      cy.getBySelector("StudioContentCancelButton").click();
      cy.getBySelector("StudioContentSaveBar").should("not.exist");
      // The field no longer holds the image, so it can be applied again.
      cy.getBySelector("AIDrawerSetValue").should("not.be.disabled");
    });

    it("offers no Apply for an image field value that is not a file", () => {
      // The generated image shows the reply was handled.
      stubMcp(() =>
        mcpReply([
          {
            type: "SET_VALUE",
            payload: { refKey: "hero_image", value: "undefined" },
          },
          {
            type: "SET_VALUE",
            payload: { refKey: "generated-image", value: "3-e2e000-stub00" },
          },
        ])
      );
      openAiPanel();
      sendPrompt("Generate a hero image");

      cy.getBySelector("AIDrawerGeneratedImage").should("exist");
      cy.getBySelector("AIDrawerSetValue").should("not.exist");
      cy.getBySelector("StudioContentSaveBar").should("not.exist");
    });
  });

  describe("canvas selection", () => {
    // The page's view as the bridge maps it: a repeated <img>, a text
    // element, and a background repeated in two inline styles.
    const TEMPLATE =
      '<div data-layout-id="1"><img src="a.jpg" alt="first">' +
      '<img src="{{this.hero_image.getImage()}}">' +
      '<img src="a.jpg" data-layout-id="2"></div>' +
      '<p data-layout-id="3">Hello <b>there</b></p>' +
      '<div style="background: url(bg.jpg)">first</div>' +
      '<section data-layout-id="4" style="background-image: url(\'bg.jpg\')">' +
      "Second</section>";
    const patch = (layoutId, tagName) => ({
      codeId: viewZUID,
      layoutId,
      isSelf: true,
      tagName,
      elementIndex: 0,
    });
    const attrSlot = (attr, value) => ({
      kind: "attribute",
      key: attr,
      attr,
      isDynamic: false,
      value,
      sourceValue: value,
      layoutEditable: true,
      control: "text",
    });
    const element = (layoutId, tagName, slots, children = []) => ({
      id: `${viewZUID}:${layoutId}`,
      kind: "element",
      tagName,
      codeId: viewZUID,
      layoutId,
      layoutPatch: patch(layoutId, tagName),
      slots,
      children,
    });
    // A text row: no tag of its own, addressed through its <p>.
    const textRow = () => ({
      id: `${viewZUID}:textOf:3:0`,
      kind: "text",
      tagName: null,
      codeId: viewZUID,
      layoutId: null,
      label: "Hello",
      layoutPatch: patch("3", "p"),
      slots: [
        {
          kind: "text",
          key: "text",
          control: "text",
          isDynamic: false,
          value: "Hello",
          sourceValue: "Hello",
          layoutEditable: true,
          textIndex: 0,
        },
      ],
      children: [],
    });

    // Selects a row on a canvas whose template is TEMPLATE, then sends a
    // prompt and yields the request's selection.
    const sendWithSelected = (rowId) => {
      serveEchoCanvas();
      stubMcp(() => mcpReply([]));
      // The page's path lookup; its response triggers clearSelection.
      cy.intercept({
        method: "GET",
        pathname: "**/search/items",
        query: { field: "path" },
      }).as("pathSearch");
      visitStudio();
      cy.wait("@pathSearch");
      recordHostCommands();
      awaitEchoCanvas();
      // Layout mode, where a row opens the Inspector, is set in an effect.
      cy.getBySelector("StudioAIButton").should("exist");
      replyFromBridge({
        type: "TEMPLATE_SOURCE_MAP",
        templateSourceByCodeId: { [viewZUID]: TEMPLATE },
      });
      replyFromBridge({
        type: "LAYERS_TREE",
        tree: [
          element("2", "img", [
            attrSlot("src", "a.jpg"),
            attrSlot("alt", "hero"),
          ]),
          element("3", "p", [], [textRow()]),
          element("4", "section", []),
        ],
      });
      cy.get(`[data-cy="StudioLayersRow"][data-node-id="${rowId}"]`).click();
      cy.getBySelector("StudioInspectorPanel").should("exist");
      openAiPanel();
      sendPrompt("Replace this image");
      return cy.get("@mcp").its("request.body.selection");
    };

    it("sends a selected image by its src and which copy it is", () => {
      sendWithSelected(`${viewZUID}:2`).should("deep.equal", {
        tagName: "img",
        outerHTML: '<img src="a.jpg" alt="hero">',
        occurrence: 1,
        boundField: null,
      });
    });

    it("sends a selected text row as its element", () => {
      sendWithSelected(`${viewZUID}:textOf:3:0`).should("deep.equal", {
        tagName: "p",
        outerHTML: "<p>Hello <b>there</b></p>",
        occurrence: 0,
        boundField: null,
      });
    });

    it("sends which copy of an inline background a selection is", () => {
      sendWithSelected(`${viewZUID}:4`).should("deep.equal", {
        tagName: "section",
        outerHTML:
          "<section style=\"background-image: url('bg.jpg')\">Second</section>",
        occurrence: 1,
        boundField: null,
      });
    });
  });
});
