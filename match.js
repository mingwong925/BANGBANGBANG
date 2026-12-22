import { randomInt } from "node:crypto";

const counts = {skip:6,peek:2,aim:2,draw:4,rapid:4,reverse:6,reroll:6,steal:4,shuffle:4};
const priority = {skip:7,draw:6,reroll:5,aim:5,steal:4,shuffle:4,peek:3,reverse:2,rapid:1};

export class Match {
  constructor(seats) {
    this.players = seats.map(seat => ({...seat,alive:true,hand:[],knows:false}));
    this.deck = Object.entries(counts).flatMap(([type,n]) => Array(n).fill(type));
    for (let i=this.deck.length-1;i>0;i--) {
      const j = randomInt(i+1);
      [this.deck[i],this.deck[j]] = [this.deck[j],this.deck[i]];
    }
    for (const player of this.players) player.hand.push(this.deck.pop(),this.deck.pop());
    this.current = 0;
    this.turn = this.direction = this.pending = this.shots = 1;
    this.phase = "action";
    this.remaining = 30000;
    this.frames = [];
    this.players[0].hand.push(this.deck.pop());
    this.chamber = 0;
    this.bullet = randomInt(6);
    this.emit("deal");
    this.emit("load");
  }

  get actor() { return this.players[this.current]; }

  view(id) {
    return {
      players:this.players.map(({hand,knows,...seat},i) => ({
        ...seat,hand:i===id ? [...hand] : Array(hand.length).fill(null)
      })),
      current:this.current,turn:this.turn,direction:this.direction,phase:this.phase,
      targeting:this.targeting,
      pending:this.pending,shots:this.shots,chamber:this.chamber,deck:this.deck.length,
      bullet:this.players[id].knows || this.phase==="ended" ? this.bullet : null
    };
  }

  // Capture each animation at the hand size it needs, never sending the deck or hidden hands.
  emit(kind,data={}) {
    this.frames.push(this.players.map((_,id) => ({kind,...data,state:this.view(id)})));
  }

  resetCylinder(kind) {
    this.chamber = 0;
    this.bullet = randomInt(6);
    for (const p of this.players) p.knows = false;
    this.emit(kind);
  }

  shuffleHands() {
    const players = this.players.filter(player=>player.alive);
    const sizes = players.map(player=>player.hand.length);
    const cards = players.flatMap(player=>player.hand);
    for (let i=cards.length-1;i>0;i--) {
      const j = randomInt(i+1);
      [cards[i],cards[j]] = [cards[j],cards[i]];
    }
    let offset = 0;
    players.forEach((player,i)=>{
      player.hand = cards.slice(offset,offset+sizes[i]);
      offset += sizes[i];
    });
  }

  finish() {
    if (this.players.filter(p=>p.alive).length===1) {
      this.phase = "ended";
      return;
    }
    if (this.actor.alive && this.actor.hand.length>3) {
      this.phase = "discard";
      this.remaining = 10000;
      return;
    }
    do this.current = (this.current+this.direction+3)%3;
    while (!this.actor.alive);
    this.turn++;
    this.shots = this.pending;
    this.phase = "action";
    this.remaining = 30000;
    if (this.deck.length) {
      this.actor.hand.push(this.deck.pop());
      this.emit("draw");
    }
  }

  shoot(target) {
    const distance = (this.bullet-this.chamber+6)%6;
    const hit = distance<this.shots;
    this.emit("shoot",{target,hit,count:Math.min(this.shots,distance+1)});
    this.pending = 1;
    this.chamber = (this.chamber+Math.min(distance,this.shots))%6;
    if (hit) {
      this.players[target].place = this.players.filter(p=>p.alive).length;
      this.players[target].alive = false;
      if (this.players.filter(p=>p.alive).length>1) this.resetCylinder("load");
    }
    this.finish();
  }

  targets(type) {
    return [0,1,2].filter(i=>i!==this.current && this.players[i].alive &&
      (type!=="steal" || this.players[i].hand.length));
  }

  act({action,index,target}) {
    const {hand} = this.actor;
    if (this.phase==="ended") return false;
    if (this.phase==="target") {
      const card = this.targeting;
      if (action!=="target" || !this.targets(card).includes(target)) return false;
      this.phase = "action";
      this.targeting = null;
      if (card==="aim") this.shoot(target);
      else {
        const victim = this.players[target].hand;
        hand.push(victim.splice(randomInt(victim.length),1)[0]);
        this.emit("steal",{target});
      }
      return true;
    }
    if (action==="shoot" && this.phase==="action") {
      this.shoot(this.current);
      return true;
    }
    if (!Number.isInteger(index) || !hand[index]) return false;
    if (this.phase==="discard") {
      if (action!=="discard") return false;
      this.emit("discard",{index});
      hand.splice(index,1);
      this.finish();
      return true;
    }
    const card = hand[index];
    if (action!=="play" || (card==="rapid" && this.shots>=3)) return false;
    if ((card==="aim" || card==="steal") && !this.targets(card).length) return false;
    this.emit("play",{index,card});
    hand.splice(index,1);
    switch (card) {
      case "peek":
        this.actor.knows = true;
        this.emit("peek");
        break;
      case "rapid": this.shots++; break;
      case "reroll": this.resetCylinder("reroll"); break;
      case "shuffle":
        this.shuffleHands();
        this.emit("shuffle");
        break;
      case "aim": case "steal":
        this.targeting = card;
        this.phase = "target";
        break;
      case "draw": this.pending = Math.min(6,this.pending+1); this.finish(); break;
      case "reverse": this.direction *= -1; this.finish(); break;
      case "skip": this.finish(); break;
    }
    return true;
  }

  botAction(level) {
    const hand = this.actor.hand;
    if (this.phase==="target") {
      const targets = this.targets(this.targeting);
      const richest = targets.sort((a,b)=>this.players[b].hand.length-this.players[a].hand.length)[0];
      return {action:"target",target:level===2 ? richest : targets[randomInt(targets.length)]};
    }
    if (this.phase==="discard") {
      const index = hand.reduce((best,card,i)=>priority[card]<priority[hand[best]] ? i : best,0);
      return {action:"discard",index};
    }
    const action = card=>({action:"play",index:hand.indexOf(card)});
    if (level>0 && !this.actor.knows && hand.includes("peek")) return action("peek");
    const risk = this.actor.knows ? (this.bullet-this.chamber+6)%6<this.shots :
      this.chamber+this.shots >= [6,4,3][level];
    if (level===0 && randomInt(3)===0) return {action:"shoot"};
    const choices = risk ? (level===2 ? ["aim","draw","reverse","skip","reroll","steal","shuffle"] :
      ["skip","draw","aim","reverse","reroll","steal","shuffle"]) : ["steal","shuffle"];
    for (const type of choices) {
      const index = hand.indexOf(type);
      const [target] = this.targets(type);
      if (index>=0 && target!==undefined) return {action:"play",index};
    }
    return {action:"shoot"};
  }
}
