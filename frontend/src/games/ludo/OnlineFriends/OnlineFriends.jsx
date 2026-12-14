import React from 'react';
import MatchWaiting from '../Shared/MatchWaiting';
export {startFriendMatch} from './Matchmaking.js';
export default function OnlineFriends(props){return <MatchWaiting {...props} title="Live Friend Room…" description="Send this 5-digit code to your friend. Ask them to select Online Friends, enter the code and tap Join Friend Room. The match starts when all seats are filled."/>;}
