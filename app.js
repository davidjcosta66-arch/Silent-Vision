
/* ==========================================
   SILENT VISION — APP.JS
   Authentication + Group Chat + Direct Messages
   Realtime + Online Presence + Typing
   DM Previews + Unread Counts + Timestamps
========================================== */

"use strict";

const SUPABASE_URL = "https://bnpepezezvzskuhlxngo.supabase.co";
const SUPABASE_KEY = "sb_publishable_KYt_GtUq9_yA7IKosMZqJQ_tLtEPBoi";

if (!window.supabase) {
  throw new Error("Supabase library failed to load.");
}

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// ==========================================
// ELEMENTS
// ==========================================

const $ = id => document.getElementById(id);

const usernameInput = $("username");
const accessCodeInput = $("accessCode");
const loginBtn = $("loginBtn");
const loginError = $("loginError");
const loginScreen = $("loginScreen");
const dashboard = $("dashboard");

const connectionStatus = $("connectionStatus");
const logoutBtn = $("logoutBtn");

const homeGreeting = $("homeGreeting");
const homeAvatar = $("homeAvatar");
const homeProfileName = $("homeProfileName");
const homeProfileUsername = $("homeProfileUsername");

const profileAvatar = $("profileAvatar");
const profileName = $("profileName");
const profileUsername = $("profileUsername");
const displayNameInput = $("displayNameInput");
const bioInput = $("bioInput");
const saveBioBtn = $("saveBioBtn");
const bioStatus = $("bioStatus");

const memberList = $("memberList");
const memberCount = $("memberCount");
const dmMemberCount = $("dmMemberCount");
const dmList = $("dmList");
const dmError = $("dmError");

const messagesBox = $("messages");
const liveStatus = $("liveStatus");
const groupLiveDot = $("groupLiveDot");
const messageInput = $("messageInput");
const sendBtn = $("sendBtn");
const sendFeedback = $("sendFeedback");
const chatError = $("chatError");

const dmChatView = $("dmChatView");
const dmMessages = $("dmMessages");
const dmChatName = $("dmChatName");
const dmChatSubtitle = $("dmChatSubtitle");
const dmChatAvatar = $("dmChatAvatar");
const dmLiveDot = $("dmLiveDot");
const dmMessageInput = $("dmMessageInput");
const dmSendBtn = $("dmSendBtn");
const dmChatError = $("dmChatError");
const dmSendFeedback = $("dmSendFeedback");

// ==========================================
// STATE
// ==========================================

let currentUser = null;
let currentProfile = null;
let members = [];

let groupConversationId = null;
let activeDMConversationId = null;
let activeDMMember = null;

let groupChannel = null;
let dmChannel = null;
let presenceChannel = null;

let onlineMemberIds = new Set();

let groupMessageIds = new Set();
let dmMessageIds = new Set();

let sendingGroupMessage = false;
let sendingDMMessage = false;

let dmOpenRequest = 0;

let dmConversationCache = new Map();
let dmPreviewCache = new Map();
let dmListRequest = 0;
let dmRefreshTimer = null;

let groupTypingUsers = new Map();
let dmTypingUsers = new Map();

let groupTypingStopTimer = null;
let dmTypingStopTimer = null;

let groupTypingTimeouts = new Map();
let dmTypingTimeout = null;

let groupTypingActive = false;
let dmTypingActive = false;

let groupTypingIndicator = null;
let dmTypingIndicator = null;

// ==========================================
// HELPERS
// ==========================================

function show(element, message) {
  if (element) element.textContent = message || "";
}

function safeText(value) {
  return String(value ?? "");
}

function initials(value) {
  return safeText(value).trim().charAt(0).toUpperCase() || "?";
}

function getDisplayName(profile) {
  return profile?.display_name || profile?.username || "Member";
}

function formatTime(date) {
  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return "";

  return parsed.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDMTime(date) {
  if (!date) return "";

  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "";

  const now = new Date();

  const sameDay =
    parsed.getDate() === now.getDate() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getFullYear() === now.getFullYear();

  if (sameDay) {
    return parsed.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const isYesterday =
    parsed.getDate() === yesterday.getDate() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getFullYear() === yesterday.getFullYear();

  if (isYesterday) return "Yesterday";

  return parsed.toLocaleDateString([], {
    day: "numeric",
    month: "short"
  });
}

function setLoggedIn(value) {
  loginScreen?.classList.toggle("hidden", value);
  dashboard?.classList.toggle("hidden", !value);
}

function setConnection(message) {
  show(connectionStatus, message);
}

function setLive(element, online) {
  if (!element) return;
  element.style.opacity = online ? "1" : ".35";
}

function scrollToBottom(element) {
  if (element) element.scrollTop = element.scrollHeight;
}

function createEmptyMessage(container, text) {
  if (!container) return;

  container.replaceChildren();

  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = text;

  container.appendChild(empty);
}

function getMemberById(id) {
  return members.find(member => member.id === id);
}

function getSenderName(senderId) {
  if (senderId === currentUser?.id) return "You";

  return getDisplayName(getMemberById(senderId));
}

function normalizeRpcResult(data) {
  if (typeof data === "string") return data;

  if (Array.isArray(data)) {
    return normalizeRpcResult(data[0]);
  }

  if (data && typeof data === "object") {
    return (
      data.start_direct_conversation ||
      data.conversation_id ||
      data.id ||
      null
    );
  }

  return null;
}

function createIconUse(symbolId) {
  const svgNS = "http://www.w3.org/2000/svg";
  const xlinkNS = "http://www.w3.org/1999/xlink";

  const svg = document.createElementNS(svgNS, "svg");
  const use = document.createElementNS(svgNS, "use");

  use.setAttribute("href", "#" + symbolId);
  use.setAttributeNS(xlinkNS, "xlink:href", "#" + symbolId);

  svg.appendChild(use);
  return svg;
}

// ==========================================
// LOCAL READ STATE
// ==========================================

function readStorageKey(conversationId) {
  return "sv_dm_read_" + currentUser.id + "_" + conversationId;
}

function getLastReadAt(conversationId) {
  try {
    return localStorage.getItem(readStorageKey(conversationId));
  } catch {
    return null;
  }
}

function saveLastReadAt(conversationId, timestamp) {
  try {
    localStorage.setItem(
      readStorageKey(conversationId),
      timestamp || new Date().toISOString()
    );
  } catch (error) {
    console.warn("READ STATE STORAGE:", error);
  }
}

function markConversationRead(conversationId, timestamp) {
  if (!conversationId || !currentUser) return;

  saveLastReadAt(
    conversationId,
    timestamp || new Date().toISOString()
  );

  const info = dmPreviewCache.get(conversationId);

  if (info) {
    info.unread = 0;
    dmPreviewCache.set(conversationId, info);
  }
}

// ==========================================
// ONLINE PRESENCE UI
// ==========================================

function isMemberOnline(memberId) {
  return onlineMemberIds.has(memberId);
}

function createPresenceDot(memberId) {
  const online = isMemberOnline(memberId);

  const dot = document.createElement("span");

  dot.className = online
    ? "sv-presence-dot online"
    : "sv-presence-dot offline";

  dot.setAttribute(
    "aria-label",
    online ? "Online" : "Offline"
  );

  dot.title = online ? "Online" : "Offline";

  Object.assign(dot.style, {
    position: "absolute",
    width: "11px",
    height: "11px",
    right: "-1px",
    bottom: "-1px",
    borderRadius: "50%",
    border: "2px solid #100b19",
    boxSizing: "border-box",
    backgroundColor: online ? "#35df91" : "#77717f",
    boxShadow: online
      ? "0 0 9px rgba(53,223,145,.65)"
      : "none",
    zIndex: "2"
  });

  return dot;
}

function addPresenceToAvatar(avatar, memberId) {
  if (!avatar) return;

  avatar.style.position = "relative";
  avatar.style.overflow = "visible";

  avatar.appendChild(createPresenceDot(memberId));
}

function updateOnlineUI() {
  const onlineCount = members.filter(member =>
    onlineMemberIds.has(member.id)
  ).length;

  setConnection("Connected · " + onlineCount + " online");

  renderMembers();
  renderDMList();
}

// ==========================================
// SUPABASE REALTIME PRESENCE
// ==========================================

async function removePresenceChannel() {
  if (!presenceChannel) {
    onlineMemberIds.clear();
    return;
  }

  const oldChannel = presenceChannel;
  presenceChannel = null;
  onlineMemberIds.clear();

  try {
    await client.removeChannel(oldChannel);
  } catch (error) {
    console.warn("PRESENCE CLEANUP:", error);
  }

  renderMembers();
  renderDMList();
}

function readPresenceState(channel) {
  if (!channel || channel !== presenceChannel) return;

  const state = channel.presenceState();
  const nextOnlineIds = new Set();

  Object.entries(state || {}).forEach(([key, presences]) => {
    if (!Array.isArray(presences) || !presences.length) return;

    nextOnlineIds.add(key);

    presences.forEach(presence => {
      if (presence?.user_id) {
        nextOnlineIds.add(presence.user_id);
      }
    });
  });

  onlineMemberIds = nextOnlineIds;
  updateOnlineUI();
}

async function subscribeToPresence() {
  if (!currentUser) return;

  await removePresenceChannel();

  const user = currentUser;
  const profile = currentProfile;

  const channel = client.channel("silent-vision-presence", {
    config: {
      presence: {
        key: user.id
      }
    }
  });

  presenceChannel = channel;

  channel.on("presence", { event: "sync" }, () => {
    readPresenceState(channel);
  });

  channel.on("presence", { event: "join" }, () => {
    readPresenceState(channel);
  });

  channel.on("presence", { event: "leave" }, () => {
    readPresenceState(channel);
  });

  channel.subscribe(async status => {
    if (presenceChannel !== channel) return;

    if (status === "SUBSCRIBED") {
      try {
        const { error } = await channel.track({
          user_id: user.id,
          username: profile?.username || "",
          display_name: getDisplayName(profile),
          online_at: new Date().toISOString()
        });

        if (error) {
          console.error("PRESENCE TRACK ERROR:", error);
        }

        readPresenceState(channel);
      } catch (error) {
        console.error("PRESENCE TRACK ERROR:", error);
      }
    } else if (
      status === "CHANNEL_ERROR" ||
      status === "TIMED_OUT"
    ) {
      console.warn("PRESENCE CONNECTION:", status);
    }
  });
}

// ==========================================
// NAVIGATION
// ==========================================

const views = {
  home: $("homeView"),
  dms: $("dmsView"),
  group: $("groupView"),
  profile: $("profileView")
};

function setActiveNav(name) {
  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === name
    );
  });
}

function switchView(name) {
  Object.values(views).forEach(view => {
    view?.classList.remove("active");
  });

  dmChatView?.classList.remove("active");

  if (views[name]) {
    views[name].classList.add("active");
  }

  setActiveNav(name);

  if (name === "dms") {
    renderDMList();
    startDMRefresh();
  } else {
    stopDMRefresh();
  }

  if (name === "group") {
    requestAnimationFrame(() => scrollToBottom(messagesBox));
  }
}

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    switchView(button.dataset.view);
  });
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    switchView(button.dataset.go);
  });
});

$("openDmsBtn")?.addEventListener("click", () => {
  switchView("dms");
});

$("openGroupBtn")?.addEventListener("click", () => {
  switchView("group");
});

$("openProfileBtn")?.addEventListener("click", () => {
  switchView("profile");
});

$("dmBackBtn")?.addEventListener("click", () => {
  closeDMChannel();
  switchView("dms");
});

// ==========================================
// LOGIN
// ==========================================

async function login() {
  const username = usernameInput.value.trim();
  const accessCode = accessCodeInput.value.trim();

  if (!username || !accessCode) {
    show(loginError, "Enter your username and access code.");
    return;
  }

  loginBtn.disabled = true;
  show(loginError, "Verifying your account...");

  try {
    const { data, error } = await client.functions.invoke(
      "silentvisionlogin",
      {
        body: {
          username,
          access_code: accessCode
        }
      }
    );

    if (error) throw error;

    if (!data?.access_token || !data?.refresh_token) {
      throw new Error(
        data?.error || "Invalid username or access code."
      );
    }

    const { error: sessionError } = await client.auth.setSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token
    });

    if (sessionError) throw sessionError;

    accessCodeInput.value = "";
    show(loginError, "");

    await loadApplication();
  } catch (error) {
    console.error("LOGIN ERROR:", error);

    show(
      loginError,
      error.message || "Login failed. Please try again."
    );

    setLoggedIn(false);
  } finally {
    loginBtn.disabled = false;
  }
}

loginBtn?.addEventListener("click", login);

accessCodeInput?.addEventListener("keydown", event => {
  if (event.key === "Enter") login();
});

usernameInput?.addEventListener("keydown", event => {
  if (event.key === "Enter") accessCodeInput.focus();
});

// ==========================================
// LOAD APPLICATION
// ==========================================

async function loadApplication() {
  setConnection("Connecting...");

  const { data, error } = await client.auth.getUser();

  if (error || !data?.user) {
    throw error || new Error("Authentication required.");
  }

  currentUser = data.user;
  setLoggedIn(true);

  await loadProfile();
  await loadMembers();
  await loadGroupConversation();
  await subscribeToPresence();

  setupTypingIndicators();

  setConnection("Connected");
  switchView("home");
}

// ==========================================
// PROFILE
// ==========================================

async function loadProfile() {
  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .single();

  if (error) throw error;

  currentProfile = data;
  updateProfileUI(data);

  if (displayNameInput) {
    displayNameInput.value = data.display_name || "";
  }

  if (bioInput) {
    bioInput.value = data.bio || "";
  }
}

function updateProfileUI(data) {
  const name = getDisplayName(data);
  const letter = initials(name);

  show(homeGreeting, "Welcome, " + name + ".");
  show(homeProfileName, name);
  show(homeProfileUsername, "@" + data.username);

  show(profileName, name);
  show(profileUsername, "@" + data.username);

  show(homeAvatar, letter);
  show(profileAvatar, letter);
}

saveBioBtn?.addEventListener("click", saveProfile);

async function saveProfile() {
  if (!currentUser) return;

  const displayName = displayNameInput.value.trim();
  const bio = bioInput.value.trim();

  if (!displayName) {
    show(bioStatus, "Please enter a display name.");
    return;
  }

  saveBioBtn.disabled = true;
  show(bioStatus, "Saving changes...");

  try {
    const { data, error } = await client
      .from("profiles")
      .update({
        display_name: displayName,
        bio,
        updated_at: new Date().toISOString()
      })
      .eq("id", currentUser.id)
      .select()
      .single();

    if (error) throw error;

    currentProfile = data;
    updateProfileUI(data);

    show(bioStatus, "Profile updated successfully.");

    await loadMembers();

    if (presenceChannel) {
      const { error: trackError } = await presenceChannel.track({
        user_id: currentUser.id,
        username: data.username || "",
        display_name: getDisplayName(data),
        online_at: new Date().toISOString()
      });

      if (trackError) {
        console.warn("PRESENCE PROFILE UPDATE:", trackError);
      }
    }
  } catch (error) {
    console.error("PROFILE ERROR:", error);
    show(bioStatus, error.message || "Could not save profile.");
  } finally {
    saveBioBtn.disabled = false;
  }
}

// ==========================================
// MEMBERS
// ==========================================

async function loadMembers() {
  const { data, error } = await client
    .from("profiles")
    .select("id, username, display_name, bio")
    .order("created_at", { ascending: true });

  if (error) throw error;

  members = data || [];

  show(memberCount, members.length);
  show(dmMemberCount, members.length + " members");

  renderMembers();
  renderDMList();
}

function renderMembers() {
  if (!memberList) return;

  memberList.replaceChildren();

  if (!members.length) {
    createEmptyMessage(memberList, "No members found.");
    return;
  }

  members.forEach(member => {
    const card = document.createElement("div");
    card.className = "member";

    const avatar = document.createElement("div");
    avatar.className = "member-avatar";
    avatar.textContent = initials(getDisplayName(member));

    addPresenceToAvatar(avatar, member.id);

    const name = document.createElement("div");
    name.className = "member-name";
    name.textContent = getDisplayName(member);

    const username = document.createElement("div");
    username.className = "member-username";
    username.textContent = "@" + member.username;

    card.append(avatar, name, username);
    memberList.appendChild(card);
  });
}

// ==========================================
// GROUP CONVERSATION
// ==========================================

async function loadGroupConversation() {
  const { data: groupRows, error: groupError } = await client
    .from("conversations")
    .select("id, type")
    .eq("type", "group");

  if (groupError) throw groupError;

  const { data: memberships, error: membershipError } = await client
    .from("memberships")
    .select("conversation_id")
    .eq("user_id", currentUser.id);

  if (membershipError) throw membershipError;

  const myConversationIds = new Set(
    (memberships || []).map(row => row.conversation_id)
  );

  const group = (groupRows || []).find(row =>
    myConversationIds.has(row.id)
  );

  if (!group) {
    throw new Error("Your group conversation could not be found.");
  }

  groupConversationId = group.id;

  await loadGroupMessages();
  subscribeToGroupMessages();
}

// ==========================================
// MESSAGE RENDERING
// ==========================================

function renderMessage(container, message, idSet) {
  if (!container || !message || !message.id) return;

  if (idSet.has(message.id)) return;

  idSet.add(message.id);

  const empty = container.querySelector(".empty-state");
  if (empty) empty.remove();

  const own = message.sender_id === currentUser?.id;

  const wrapper = document.createElement("div");
  wrapper.className = own ? "message mine" : "message";

  const sender = document.createElement("div");
  sender.className = "sender";
  sender.textContent = getSenderName(message.sender_id);

  const content = document.createElement("div");
  content.className = "content";
  content.textContent = safeText(message.content);

  const time = document.createElement("div");
  time.className = "time";
  time.textContent = formatTime(message.created_at);

  wrapper.append(sender, content, time);
  container.appendChild(wrapper);

  scrollToBottom(container);
}

// ==========================================
// GROUP MESSAGE HISTORY
// ==========================================

async function loadGroupMessages() {
  createEmptyMessage(messagesBox, "Loading messages...");

  const { data, error } = await client
    .from("messages")
    .select("id, conversation_id, sender_id, content, created_at")
    .eq("conversation_id", groupConversationId)
    .order("created_at", { ascending: true });

  if (error) throw error;

  messagesBox.replaceChildren();
  groupMessageIds.clear();

  if (!data?.length) {
    createEmptyMessage(
      messagesBox,
      "No messages yet. Start the conversation."
    );
    return;
  }

  data.forEach(message => {
    renderMessage(messagesBox, message, groupMessageIds);
  });
}

// ==========================================
// TYPING INDICATORS
// ==========================================

function createTypingIndicator() {
  const element = document.createElement("div");
  element.className = "sv-typing-indicator";
  element.style.display = "none";
  element.style.alignItems = "center";
  element.style.gap = "8px";
  element.style.padding = "7px 13px";
  element.style.margin = "4px 10px";
  element.style.fontSize = "12px";
  element.style.color = "#cbb8ed";

  const label = document.createElement("span");
  label.className = "sv-typing-label";

  const dots = document.createElement("span");
  dots.className = "sv-typing-dots";

  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("span");
    dot.textContent = "•";
    dots.appendChild(dot);
  }

  element.append(label, dots);
  return element;
}

function setupTypingIndicators() {
  if (messagesBox && !groupTypingIndicator) {
    groupTypingIndicator = createTypingIndicator();
    messagesBox.insertAdjacentElement(
      "afterend",
      groupTypingIndicator
    );
  }

  if (dmMessages && !dmTypingIndicator) {
    dmTypingIndicator = createTypingIndicator();
    dmMessages.insertAdjacentElement(
      "afterend",
      dmTypingIndicator
    );
  }

  if (!document.getElementById("sv-typing-styles")) {
    const style = document.createElement("style");
    style.id = "sv-typing-styles";
    style.textContent = `
      .sv-typing-dots {
        display: inline-flex;
        gap: 2px;
      }
      .sv-typing-dots span {
        font-size: 17px;
        line-height: 10px;
        animation: svTyping 1s infinite ease-in-out;
      }
      .sv-typing-dots span:nth-child(2) {
        animation-delay: .15s;
      }
      .sv-typing-dots span:nth-child(3) {
        animation-delay: .3s;
      }
      @keyframes svTyping {
        0%, 60%, 100% {
          opacity: .3;
          transform: translateY(0);
        }
        30% {
          opacity: 1;
          transform: translateY(-3px);
        }
      }
    `;
    document.head.appendChild(style);
  }
}

function renderTypingUsers(element, map) {
  if (!element) return;

  const names = [...map.values()]
    .map(item => item.name)
    .filter(Boolean);

  const label = element.querySelector(".sv-typing-label");

  if (!names.length) {
    element.style.display = "none";
    return;
  }

  if (names.length === 1) {
    label.textContent = names[0] + " is typing";
  } else if (names.length === 2) {
    label.textContent = names.join(" and ") + " are typing";
  } else {
    label.textContent = "Several people are typing";
  }

  element.style.display = "flex";
}

function receiveTyping(map, element, payload, isTyping) {
  if (!payload?.user_id) return;
  if (payload.user_id === currentUser?.id) return;

  if (isTyping) {
    map.set(payload.user_id, {
      name: payload.display_name ||
        payload.username ||
        "Member"
    });

    if (map === groupTypingUsers) {
      clearTimeout(groupTypingTimeouts.get(payload.user_id));

      const timer = setTimeout(() => {
        map.delete(payload.user_id);
        renderTypingUsers(element, map);
        groupTypingTimeouts.delete(payload.user_id);
      }, 2500);

      groupTypingTimeouts.set(payload.user_id, timer);
    } else {
      clearTimeout(dmTypingTimeout);

      dmTypingTimeout = setTimeout(() => {
        map.delete(payload.user_id);
        renderTypingUsers(element, map);
      }, 2500);
    }
  } else {
    map.delete(payload.user_id);

    if (map === groupTypingUsers) {
      clearTimeout(groupTypingTimeouts.get(payload.user_id));
      groupTypingTimeouts.delete(payload.user_id);
    }
  }

  renderTypingUsers(element, map);
}

async function broadcastTyping(channel, eventName) {
  if (!channel || !currentUser) return;

  try {
    await channel.send({
      type: "broadcast",
      event: eventName,
      payload: {
        user_id: currentUser.id,
        username: currentProfile?.username || "",
        display_name: getDisplayName(currentProfile)
      }
    });
  } catch (error) {
    console.warn("TYPING BROADCAST:", error);
  }
}

function handleTypingInput(type) {
  if (type === "group") {
    if (!groupChannel || !messageInput) return;

    clearTimeout(groupTypingStopTimer);

    if (messageInput.value.trim() && !groupTypingActive) {
      groupTypingActive = true;
      void broadcastTyping(groupChannel, "typing");
    }

    if (!messageInput.value.trim()) {
      groupTypingActive = false;
      void broadcastTyping(groupChannel, "stop_typing");
      return;
    }

    groupTypingStopTimer = setTimeout(() => {
      groupTypingActive = false;
      void broadcastTyping(groupChannel, "stop_typing");
    }, 1300);
  }

  if (type === "dm") {
    if (!dmChannel || !dmMessageInput) return;

    clearTimeout(dmTypingStopTimer);

    if (dmMessageInput.value.trim() && !dmTypingActive) {
      dmTypingActive = true;
      void broadcastTyping(dmChannel, "typing");
    }

    if (!dmMessageInput.value.trim()) {
      dmTypingActive = false;
      void broadcastTyping(dmChannel, "stop_typing");
      return;
    }

    dmTypingStopTimer = setTimeout(() => {
      dmTypingActive = false;
      void broadcastTyping(dmChannel, "stop_typing");
    }, 1300);
  }
}

messageInput?.addEventListener("input", () => {
  handleTypingInput("group");
});

dmMessageInput?.addEventListener("input", () => {
  handleTypingInput("dm");
});

function stopGroupTyping() {
  clearTimeout(groupTypingStopTimer);
  groupTypingActive = false;

  if (groupChannel) {
    void broadcastTyping(groupChannel, "stop_typing");
  }
}

function stopDMTyping() {
  clearTimeout(dmTypingStopTimer);
  dmTypingActive = false;

  if (dmChannel) {
    void broadcastTyping(dmChannel, "stop_typing");
  }
}

// ==========================================
// GROUP REALTIME
// ==========================================

async function removeGroupChannel() {
  if (!groupChannel) return;

  const oldChannel = groupChannel;
  groupChannel = null;

  try {
    await client.removeChannel(oldChannel);
  } catch (error) {
    console.warn("GROUP CHANNEL CLEANUP:", error);
  }
}

async function subscribeToGroupMessages() {
  await removeGroupChannel();

  if (!groupConversationId) return;

  const channel = client
    .channel("sv-group-" + groupConversationId)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: "conversation_id=eq." + groupConversationId
      },
      payload => {
        renderMessage(
          messagesBox,
          payload.new,
          groupMessageIds
        );
      }
    )
    .on(
      "broadcast",
      { event: "typing" },
      ({ payload }) => {
        receiveTyping(
          groupTypingUsers,
          groupTypingIndicator,
          payload,
          true
        );
      }
    )
    .on(
      "broadcast",
      { event: "stop_typing" },
      ({ payload }) => {
        receiveTyping(
          groupTypingUsers,
          groupTypingIndicator,
          payload,
          false
        );
      }
    );

  groupChannel = channel;

  channel.subscribe(status => {
    const connected = status === "SUBSCRIBED";

    show(liveStatus, connected ? "Live" : "Connecting");
    setLive(groupLiveDot, connected);
  });
}

// ==========================================
// SEND GROUP MESSAGE
// ==========================================

sendBtn?.addEventListener("click", sendGroupMessage);

messageInput?.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendGroupMessage();
  }
});

async function sendGroupMessage() {
  if (sendingGroupMessage) return;

  if (!currentUser || !groupConversationId) {
    show(chatError, "Group conversation is not ready. Please try again.");
    return;
  }

  const content = messageInput.value.trim();
  if (!content) return;

  sendingGroupMessage = true;
  sendBtn.disabled = true;

  stopGroupTyping();

  show(chatError, "");
  show(sendFeedback, "Sending...");

  try {
    const { data, error } = await client
      .from("messages")
      .insert({
        conversation_id: groupConversationId,
        sender_id: currentUser.id,
        content
      })
      .select("id, conversation_id, sender_id, content, created_at")
      .single();

    if (error) throw error;

    renderMessage(messagesBox, data, groupMessageIds);

    messageInput.value = "";
    show(sendFeedback, "Sent");
    messageInput.focus();
  } catch (error) {
    console.error("GROUP SEND ERROR:", error);
    show(chatError, error.message || "Message could not be sent.");
    show(sendFeedback, "");
  } finally {
    sendingGroupMessage = false;
    sendBtn.disabled = false;
  }
}

// ==========================================
// DM CONVERSATION LOOKUP
// ==========================================

async function getDMConversation(member) {
  const { data, error } = await client.rpc(
    "start_direct_conversation",
    {
      target_user_id: member.id
    }
  );

  if (error) throw error;

  const conversationId = normalizeRpcResult(data);

  if (!conversationId) {
    throw new Error("Could not get the DM conversation ID.");
  }

  dmConversationCache.set(member.id, conversationId);

  return conversationId;
}

// ==========================================
// DM PREVIEW + UNREAD DATA
// ==========================================

async function getDMPreview(member) {
  const conversationId = await getDMConversation(member);

  const { data: latestRows, error: latestError } = await client
    .from("messages")
    .select("id, sender_id, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (latestError) throw latestError;

  const latest = latestRows?.[0] || null;

  let unread = 0;

  if (latest) {
    let lastRead = getLastReadAt(conversationId);

    // On first use, establish a baseline instead of counting
    // every old message as unread.
    if (!lastRead) {
      saveLastReadAt(conversationId, latest.created_at);
      lastRead = latest.created_at;
    }

    if (
      activeDMConversationId === conversationId &&
      dmChatView?.classList.contains("active")
    ) {
      saveLastReadAt(conversationId, latest.created_at);
      lastRead = latest.created_at;
    }

    if (lastRead) {
      const { count, error: countError } = await client
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", conversationId)
        .neq("sender_id", currentUser.id)
        .gt("created_at", lastRead);

      if (countError) throw countError;

      unread = count || 0;
    }
  }

  const info = {
    conversationId,
    latest,
    unread
  };

  dmPreviewCache.set(conversationId, info);

  return info;
}

// ==========================================
// DIRECT MESSAGE LIST
// ==========================================

function renderDMCard(member, info) {
  const button = document.createElement("button");
  button.className = "dm-card";
  button.type = "button";

  const avatar = document.createElement("div");
  avatar.className = "member-avatar";
  avatar.textContent = initials(getDisplayName(member));

  addPresenceToAvatar(avatar, member.id);

  const copy = document.createElement("div");
  copy.className = "dm-copy";

  const top = document.createElement("div");
  top.className = "sv-dm-top";

  const name = document.createElement("strong");
  name.textContent = getDisplayName(member);

  const timestamp = document.createElement("time");
  timestamp.className = "sv-dm-time";
  timestamp.textContent = formatDMTime(info?.latest?.created_at);

  top.append(name, timestamp);

  const bottom = document.createElement("div");
  bottom.className = "sv-dm-bottom";

  const preview = document.createElement("small");
  preview.className = "sv-dm-preview";

  if (info?.latest) {
    const prefix =
      info.latest.sender_id === currentUser.id
        ? "You: "
        : "";

    preview.textContent =
      prefix + safeText(info.latest.content);
  } else {
    preview.textContent = "Start a conversation";
  }

  bottom.appendChild(preview);

  if (info?.unread > 0) {
    const badge = document.createElement("span");
    badge.className = "sv-unread-badge";
    badge.textContent =
      info.unread > 99 ? "99+" : String(info.unread);

    badge.setAttribute(
      "aria-label",
      info.unread + " unread messages"
    );

    bottom.appendChild(badge);
  }

  copy.append(top, bottom);

  const arrow = document.createElement("span");
  arrow.className = "dm-arrow";
  arrow.appendChild(createIconUse("i-arrow"));

  button.append(avatar, copy, arrow);

  button.addEventListener("click", () => {
    openDirectMessage(member);
  });

  return button;
}

async function renderDMList() {
  if (!dmList || !currentUser) return;

  const requestId = ++dmListRequest;

  const otherMembers = members.filter(
    member => member.id !== currentUser.id
  );

  if (!otherMembers.length) {
    createEmptyMessage(dmList, "No other members found.");
    return;
  }

  dmList.replaceChildren();

  const loading = document.createElement("div");
  loading.className = "empty-state";
  loading.textContent = "Loading conversations...";
  dmList.appendChild(loading);

  const results = await Promise.all(
    otherMembers.map(async member => {
      try {
        const info = await getDMPreview(member);
        return { member, info, error: null };
      } catch (error) {
        console.warn("DM PREVIEW ERROR:", member.username, error);
        return { member, info: null, error };
      }
    })
  );

  if (requestId !== dmListRequest || !currentUser) return;

  dmList.replaceChildren();

  results.forEach(({ member, info }) => {
    if (!info) return;

    dmList.appendChild(renderDMCard(member, info));
  });

  if (!dmList.children.length) {
    createEmptyMessage(
      dmList,
      "Could not load conversations. Please refresh."
    );
  }
}

// ==========================================
// DM LIST REFRESH
// ==========================================

function startDMRefresh() {
  stopDMRefresh();

  dmRefreshTimer = setInterval(() => {
    if (views.dms?.classList.contains("active")) {
      void renderDMList();
    }
  }, 15000);
}

function stopDMRefresh() {
  if (dmRefreshTimer) {
    clearInterval(dmRefreshTimer);
    dmRefreshTimer = null;
  }
}

// ==========================================
// DIRECT MESSAGE CHANNEL CLEANUP
// ==========================================

async function disposeDMRealtime() {
  if (!dmChannel) return;

  const oldChannel = dmChannel;
  dmChannel = null;

  try {
    await client.removeChannel(oldChannel);
  } catch (error) {
    console.warn("DM CHANNEL CLEANUP:", error);
  }
}

function closeDMChannel() {
  dmOpenRequest++;

  stopDMTyping();
  void disposeDMRealtime();

  activeDMConversationId = null;
  activeDMMember = null;

  dmMessageIds.clear();
  dmTypingUsers.clear();

  if (dmTypingIndicator) {
    dmTypingIndicator.style.display = "none";
  }

  setLive(dmLiveDot, false);
}

// ==========================================
// OPEN DIRECT MESSAGE
// ==========================================

async function openDirectMessage(member) {
  if (!member || member.id === currentUser?.id) return;

  const requestId = ++dmOpenRequest;

  show(dmError, "");
  show(dmChatError, "");
  show(dmSendFeedback, "");

  stopDMRefresh();
  stopDMTyping();

  await disposeDMRealtime();

  if (requestId !== dmOpenRequest) return;

  activeDMConversationId = null;
  activeDMMember = member;
  dmMessageIds.clear();
  dmTypingUsers.clear();

  if (dmTypingIndicator) {
    dmTypingIndicator.style.display = "none";
  }

  show(dmChatName, getDisplayName(member));
  show(dmChatSubtitle, "@" + member.username);
  show(dmChatAvatar, initials(getDisplayName(member)));

  views.dms?.classList.remove("active");
  dmChatView?.classList.add("active");
  setActiveNav("dms");

  createEmptyMessage(dmMessages, "Opening conversation...");

  try {
    const conversationId = await getDMConversation(member);

    if (requestId !== dmOpenRequest) return;

    activeDMConversationId = conversationId;

    await loadDMMessages();

    if (requestId !== dmOpenRequest) return;

    // Mark the conversation read after its history is loaded.
    const latest = await getLatestDMMessage(conversationId);

    if (requestId !== dmOpenRequest) return;

    markConversationRead(
      conversationId,
      latest?.created_at || new Date().toISOString()
    );

    subscribeToDMMessages(conversationId);

    dmMessageInput?.focus();

    void renderDMList();
  } catch (error) {
    console.error("DM OPEN ERROR:", error);

    if (requestId === dmOpenRequest) {
      show(
        dmChatError,
        error.message || "Could not open this conversation."
      );
    }
  }
}

async function getLatestDMMessage(conversationId) {
  const { data, error } = await client
    .from("messages")
    .select("id, sender_id, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) throw error;

  return data?.[0] || null;
}

// ==========================================
// DIRECT MESSAGE HISTORY
// ==========================================

async function loadDMMessages() {
  if (!activeDMConversationId) {
    throw new Error("No active direct conversation.");
  }

  const conversationId = activeDMConversationId;

  createEmptyMessage(dmMessages, "Loading messages...");

  const { data, error } = await client
    .from("messages")
    .select("id, conversation_id, sender_id, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (error) throw error;

  if (activeDMConversationId !== conversationId) return;

  dmMessages.replaceChildren();
  dmMessageIds.clear();

  if (!data?.length) {
    createEmptyMessage(
      dmMessages,
      "No messages yet. Say hello!"
    );
    return;
  }

  data.forEach(message => {
    renderMessage(dmMessages, message, dmMessageIds);
  });
}

// ==========================================
// DIRECT MESSAGE REALTIME
// ==========================================

async function subscribeToDMMessages(conversationId) {
  await disposeDMRealtime();

  if (!conversationId) return;
  if (activeDMConversationId !== conversationId) return;

  const channel = client
    .channel("sv-dm-" + conversationId)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: "conversation_id=eq." + conversationId
      },
      payload => {
        if (activeDMConversationId !== conversationId) return;

        renderMessage(
          dmMessages,
          payload.new,
          dmMessageIds
        );

        if (payload.new.sender_id !== currentUser.id) {
          markConversationRead(
            conversationId,
            payload.new.created_at
          );
        }

        void renderDMList();
      }
    )
    .on(
      "broadcast",
      { event: "typing" },
      ({ payload }) => {
        if (activeDMConversationId !== conversationId) return;

        receiveTyping(
          dmTypingUsers,
          dmTypingIndicator,
          payload,
          true
        );
      }
    )
    .on(
      "broadcast",
      { event: "stop_typing" },
      ({ payload }) => {
        if (activeDMConversationId !== conversationId) return;

        receiveTyping(
          dmTypingUsers,
          dmTypingIndicator,
          payload,
          false
        );
      }
    );

  dmChannel = channel;

  channel.subscribe(status => {
    if (activeDMConversationId !== conversationId) return;

    setLive(dmLiveDot, status === "SUBSCRIBED");
  });
}

// ==========================================
// SEND DIRECT MESSAGE
// ==========================================

dmSendBtn?.addEventListener("click", sendDMMessage);

dmMessageInput?.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendDMMessage();
  }
});

async function sendDMMessage() {
  if (sendingDMMessage) return;

  if (!currentUser) {
    show(dmChatError, "Please sign in again.");
    return;
  }

  if (!activeDMConversationId) {
    show(
      dmChatError,
      "Conversation is not ready. Go back and open this DM again."
    );
    return;
  }

  const content = dmMessageInput.value.trim();
  if (!content) return;

  const conversationId = activeDMConversationId;

  sendingDMMessage = true;
  dmSendBtn.disabled = true;

  stopDMTyping();

  show(dmChatError, "");
  show(dmSendFeedback, "Sending...");

  try {
    const { data, error } = await client
      .from("messages")
      .insert({
        conversation_id: conversationId,
        sender_id: currentUser.id,
        content
      })
      .select("id, conversation_id, sender_id, content, created_at")
      .single();

    if (error) throw error;

    if (activeDMConversationId !== conversationId) return;

    renderMessage(dmMessages, data, dmMessageIds);

    dmMessageInput.value = "";
    show(dmSendFeedback, "Sent");
    dmMessageInput.focus();

    markConversationRead(conversationId, data.created_at);

    void renderDMList();
  } catch (error) {
    console.error("DM SEND ERROR:", error);

    show(
      dmChatError,
      error.message || "Message could not be sent."
    );

    show(dmSendFeedback, "");
  } finally {
    sendingDMMessage = false;
    dmSendBtn.disabled = false;
  }
}

// ==========================================
// LOGOUT
// ==========================================

logoutBtn?.addEventListener("click", logout);

async function logout() {
  stopDMRefresh();
  stopGroupTyping();
  stopDMTyping();

  await removePresenceChannel();
  await removeGroupChannel();

  await disposeDMRealtime();

  try {
    const { error } = await client.auth.signOut();
    if (error) throw error;
  } catch (error) {
    console.error("LOGOUT ERROR:", error);
    show(loginError, error.message || "Could not sign out.");
  }

  groupTypingTimeouts.forEach(timer => clearTimeout(timer));
  groupTypingTimeouts.clear();

  clearTimeout(dmTypingTimeout);

  currentUser = null;
  currentProfile = null;
  members = [];

  onlineMemberIds.clear();

  groupConversationId = null;
  activeDMConversationId = null;
  activeDMMember = null;

  groupMessageIds.clear();
  dmMessageIds.clear();

  groupTypingUsers.clear();
  dmTypingUsers.clear();

  dmConversationCache.clear();
  dmPreviewCache.clear();

  groupTypingActive = false;
  dmTypingActive = false;

  setLoggedIn(false);
  setConnection("");

  show(loginError, "");
  show(chatError, "");
  show(dmError, "");
  show(dmChatError, "");
  show(sendFeedback, "");
  show(dmSendFeedback, "");
  show(bioStatus, "");

  if (usernameInput) usernameInput.value = "";
  if (accessCodeInput) accessCodeInput.value = "";

  createEmptyMessage(messagesBox, "Loading messages...");
  createEmptyMessage(dmMessages, "Open a conversation to start chatting.");

  switchView("home");
}

// ==========================================
// SESSION RESTORE
// ==========================================

async function initialize() {
  try {
    const { data, error } = await client.auth.getSession();

    if (error) throw error;

    if (data?.session) {
      await loadApplication();
    } else {
      setLoggedIn(false);
    }
  } catch (error) {
    console.error("INITIALIZATION ERROR:", error);

    setLoggedIn(false);

    show(
      loginError,
      "Unable to connect. Please try signing in again."
    );
  }
}

initialize();
