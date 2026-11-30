#!/bin/sh
# Allow Attendee/backend private ports only from the x86 bot worker (10.0.0.108).
iptables -N REWEAVE-PRIVATE 2>/dev/null || iptables -F REWEAVE-PRIVATE
iptables -A REWEAVE-PRIVATE -s 10.0.0.108/32 -j RETURN
iptables -A REWEAVE-PRIVATE -j DROP
iptables -C DOCKER-USER -i enp0s6 -p tcp -m conntrack --ctorigdst 10.0.0.157 -m multiport --dports 3000,5432,6379,8333 -j REWEAVE-PRIVATE 2>/dev/null || \
  iptables -I DOCKER-USER 1 -i enp0s6 -p tcp -m conntrack --ctorigdst 10.0.0.157 -m multiport --dports 3000,5432,6379,8333 -j REWEAVE-PRIVATE
